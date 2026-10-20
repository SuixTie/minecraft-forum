import { Router } from 'express';
import multer from 'multer';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { db, auth, fail, type AuthRequest } from './core.js';
export const router = Router();
router.use(auth);
export const uploadDir = path.resolve(process.env.UPLOAD_DIR ?? './uploads');
await mkdir(uploadDir, { recursive: true });
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 10 * 1024 * 1024, fields: 0 },
});
function fileType(buf: Buffer, name: string) {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.png' && buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return 'image/png';
  if (['.jpg', '.jpeg'].includes(ext) && buf.subarray(0, 3).equals(Buffer.from([255, 216, 255])))
    return 'image/jpeg';
  if (ext === '.gif' && ['GIF87a', 'GIF89a'].includes(buf.subarray(0, 6).toString()))
    return 'image/gif';
  if (
    ext === '.webp' &&
    buf.subarray(0, 4).toString() === 'RIFF' &&
    buf.subarray(8, 12).toString() === 'WEBP'
  )
    return 'image/webp';
  if (ext === '.pdf' && buf.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (ext === '.zip' && buf.subarray(0, 2).toString() === 'PK') return 'application/zip';
  if (ext === '.txt' && !buf.includes(0)) {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(buf);
      return 'text/plain';
    } catch {}
  }
  fail(400, 'Допустимы PNG, JPEG, GIF, WebP, PDF, ZIP и UTF-8 TXT');
}
router.post(
  '/uploads',
  rateLimit({ windowMs: 3600000, limit: 20, message: { error: 'Лимит: 20 файлов в час' } }),
  upload.single('file'),
  async (req, res) => {
    if (!req.file?.buffer.length) fail(400, 'Выберите непустой файл');
    const owner_id = (req as unknown as AuthRequest).uid;
    if ((await db.upload.count({ where: { owner_id } })) >= 1000)
      fail(413, 'Исчерпан лимит файлов аккаунта');
    const file_name = path
        .basename(req.file.originalname)
        .replace(/[\x00-\x1f\x7f]/g, '')
        .slice(0, 255),
      file_type = fileType(req.file.buffer, file_name),
      upload_id = randomUUID(),
      storage_path = path.join(uploadDir, upload_id);
    await writeFile(storage_path, req.file.buffer, { flag: 'wx', mode: 0o600 });
    try {
      await db.upload.create({
        data: { upload_id, owner_id, file_name, file_type, storage_path: upload_id },
      });
    } catch (e) {
      await unlink(storage_path);
      throw e;
    }
    res.status(201).json({ upload_id, file_name, file_type, url: `/api/files/${upload_id}` });
  },
);
router.get('/files/:id', async (req, res) => {
  const upload_id = z.uuid().parse(req.params.id),
    up = await db.upload.findUnique({ where: { upload_id } });
  if (!up) fail(404, 'Файл не найден');
  const [attachment, avatar] = await Promise.all([
    db.attachment.findFirst({
      where: {
        upload_id,
        message_ref: { status: 'visible', topic_ref: { status: { notIn: ['hidden', 'deleted'] } } },
      },
    }),
    db.user.findFirst({
      where: { avatar_url: `/api/files/${upload_id}`, account_status: 'active' },
    }),
  ]);
  // A published attachment is not accessible after its message/topic is removed, even to its owner.
  const ownDraft = up.owner_id === (req as unknown as AuthRequest).uid && !up.claimed_at;
  if (!attachment && !avatar && !ownDraft) fail(404, 'Файл недоступен');
  const inline = up.file_type.startsWith('image/');
  res.setHeader('Content-Type', up.file_type);
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="download"; filename*=UTF-8''${encodeURIComponent(up.file_name).replace(/'/g, '%27')}`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.sendFile(path.join(uploadDir, path.basename(up.storage_path)));
});
