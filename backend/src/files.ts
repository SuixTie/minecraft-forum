import { Router } from "express";
import multer from "multer";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  db,
  auth,
  optionalAuth,
  staffReader,
  fail,
  currentForumSettings,
  type AuthRequest,
} from "./core.js";
import { safeFilename } from "./filename.js";
export const router = Router();
export const uploadDir = path.resolve(process.env.UPLOAD_DIR ?? "./uploads");
await mkdir(uploadDir, { recursive: true });
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 50 * 1024 * 1024, fields: 0 },
});
function fileType(buf: Buffer, name: string) {
  const ext = path.extname(name).toLowerCase();
  if (
    ext === ".png" &&
    buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return "image/png";
  if (
    [".jpg", ".jpeg"].includes(ext) &&
    buf.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
  )
    return "image/jpeg";
  if (
    ext === ".gif" &&
    ["GIF87a", "GIF89a"].includes(buf.subarray(0, 6).toString())
  )
    return "image/gif";
  if (
    ext === ".webp" &&
    buf.subarray(0, 4).toString() === "RIFF" &&
    buf.subarray(8, 12).toString() === "WEBP"
  )
    return "image/webp";
  if (ext === ".pdf" && buf.subarray(0, 5).toString() === "%PDF-")
    return "application/pdf";
  if (ext === ".zip" && buf.subarray(0, 2).toString() === "PK")
    return "application/zip";
  if (ext === ".txt" && !buf.includes(0)) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(buf);
      return "text/plain";
    } catch {}
  }
  fail(400, "Допустимы PNG, JPEG, GIF, WebP, PDF, ZIP и UTF-8 TXT");
}
router.post(
  "/uploads",
  auth,
  rateLimit({
    windowMs: 3600000,
    limit: 20,
    message: { error: "Лимит: 20 файлов в час" },
  }),
  upload.single("file"),
  async (req, res) => {
    if (!req.file?.buffer.length) fail(400, "Выберите непустой файл");
    const owner_id = (req as unknown as AuthRequest).uid;
    if ((await db.upload.count({ where: { owner_id } })) >= 1000)
      fail(413, "Исчерпан лимит файлов аккаунта");
    const settings = await currentForumSettings();
    const file_name = safeFilename(req.file.originalname);
    const bytes = req.file.buffer;
    if (bytes.length > settings.max_file_size_mb * 1024 * 1024)
      fail(413, `Максимальный размер файла — ${settings.max_file_size_mb} МБ`);
    const file_type = fileType(bytes, file_name);
    if (!settings.allowed_file_types.includes(file_type))
      fail(400, "Этот тип файла временно не разрешён администратором");
    const upload_id = randomUUID();
    // Free hosting disks are ephemeral. Keep authoritative bytes in PostgreSQL,
    // separately from metadata so listing messages never loads file contents.
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7391021)`;
      const used = await tx.uploadContent.aggregate({
        _sum: { byte_size: true },
      });
      const configured = Number(process.env.MAX_UPLOAD_STORAGE_MB ?? 200);
      const limit =
        (Number.isFinite(configured) && configured > 0 ? configured : 200) *
        1024 *
        1024;
      if ((used._sum.byte_size ?? 0) + bytes.length > limit)
        fail(413, "Хранилище файлов заполнено. Обратитесь к администратору.");
      await tx.upload.create({
        data: {
          upload_id,
          owner_id,
          file_name,
          file_type,
          storage_path: upload_id,
          content: {
            create: { data: new Uint8Array(bytes), byte_size: bytes.length },
          },
        },
      });
    });
    res.status(201).json({
      upload_id,
      file_name,
      file_type,
      url: `/api/files/${upload_id}`,
    });
  },
);
router.get("/files/:id", optionalAuth, async (req, res) => {
  const upload_id = z.uuid().parse(req.params.id),
    up = await db.upload.findUnique({ where: { upload_id } });
  if (!up) fail(404, "Файл не найден");
  const inspect = await staffReader(req);
  const [attachment, avatar, support] = await Promise.all([
    db.attachment.findFirst({
      where: {
        upload_id,
        message_ref: {
          ...(inspect
            ? {}
            : {
                status: "visible",
                topic_ref: { status: { notIn: ["hidden", "deleted"] } },
              }),
        },
      },
    }),
    db.user.findFirst({
      where: {
        avatar_url: `/api/files/${upload_id}`,
        account_status: "active",
      },
    }),
    db.supportAttachment.findFirst({
      where: {
        upload_id,
        ...(inspect
          ? {}
          : {
              ticket_ref: {
                requester_id: (req as Partial<AuthRequest>).uid ?? 0,
              },
            }),
      },
    }),
  ]);
  // A published attachment is not accessible after its message/topic is removed, even to its owner.
  const currentUserId = (req as Partial<AuthRequest>).uid;
  const ownDraft = Boolean(
    currentUserId && up.owner_id === currentUserId && !up.claimed_at,
  );
  if (!attachment && !avatar && !support && !ownDraft)
    fail(404, "Файл недоступен");
  let stored = await db.uploadContent.findUnique({ where: { upload_id } });
  if (!stored) {
    // Preserve any surviving pre-migration files. Never invent missing bytes.
    let bytes: Buffer;
    try {
      bytes = await readFile(
        path.join(uploadDir, path.basename(up.storage_path)),
      );
    } catch (error) {
      if (
        ["ENOENT", "ENOTDIR"].includes(
          (error as NodeJS.ErrnoException).code ?? "",
        )
      )
        fail(
          410,
          "Исходный файл утрачен в старом хранилище. Попросите автора загрузить его повторно.",
        );
      throw error;
    }
    stored = await db.uploadContent.upsert({
      where: { upload_id },
      create: {
        upload_id,
        data: new Uint8Array(bytes),
        byte_size: bytes.length,
      },
      update: {},
    });
  }
  const inline = up.file_type.startsWith("image/");
  res.setHeader("Content-Type", up.file_type);
  res.setHeader(
    "Content-Disposition",
    `${inline ? "inline" : "attachment"}; filename="download"; filename*=UTF-8''${encodeURIComponent(safeFilename(up.file_name)).replace(/'/g, "%27")}`,
  );
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.send(Buffer.from(stored.data));
});
