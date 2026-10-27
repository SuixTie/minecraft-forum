import { Router } from "express";
import bcrypt from "bcrypt";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import {
  db,
  auth,
  isAdminSession,
  fail,
  publicUser,
  setSession,
  recordActivity,
  cookieOptions,
  serial,
  refreshExpiredBan,
  activeBanNotice,
  currentForumSettings,
  type AuthRequest,
} from "./core.js";
export const router = Router();
const limit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Слишком много попыток. Попробуйте через 15 минут" },
});
const password = z
  .string()
  .min(10, "Пароль: минимум 10 символов")
  .refine(
    (v) => Buffer.byteLength(v, "utf8") <= 72,
    "Пароль: максимум 72 байта",
  );
const username = z
  .string()
  .trim()
  .min(3)
  .max(50)
  .regex(/^[\p{L}\p{N}_-]+$/u, "Ник: буквы, цифры, дефис и подчёркивание");

// Extended user select — includes role and account status for frontend role checks
const fullUser = {
  ...publicUser,
  account_status: true,
  role_ref: { select: { name: true } },
} as const;

router.post("/auth/register", limit, async (req, res) => {
  const input = z
    .object({ username, email: z.string().email().max(255), password })
    .parse(req.body);
  const settings = await currentForumSettings();
  if (!settings.registration_enabled)
    fail(403, "Регистрация временно отключена администратором");
  const hash = await bcrypt.hash(input.password, 12);
  const result = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7391022)`;
    if (await tx.admin.findFirst({
      where: { login: { equals: input.username, mode: "insensitive" } },
    })) fail(409, "Этот ник занят");
    const role = await tx.role.upsert({
      where: { name: "user" },
      create: { name: "user", description: "Зарегистрированный пользователь" },
      update: {},
    });
    const user = await tx.user.create({
      data: {
        username: input.username,
        email: input.email.toLowerCase(),
        password_hash: hash,
        role_id: role.role_id,
      },
      select: fullUser,
    });
    const session = await tx.userSession.create({
      data: { user_id: user.user_id },
    });
    return { user, session };
  });
  await recordActivity(result.user.user_id);
  setSession(res, result.user.user_id, result.session.token);
  res.status(201).json(result.user);
});
// A dummy bcrypt comparison avoids skipping the expensive verification for unknown accounts.
const dummyHash = await bcrypt.hash("not-a-real-account-password", 12);
function adminIdentity(admin: { admin_id: number; login: string; created_at: Date }) {
  return {
    user_id: 0, admin_id: admin.admin_id, account_type: "admin",
    username: admin.login, avatar_url: null, bio: null,
    registered_at: admin.created_at, account_status: "active", role_ref: { name: "admin" },
  };
}
router.post("/auth/login", limit, async (req, res) => {
  const input = z
    .object({
      login: z.string().trim().min(1).max(255),
      password: z
        .string()
        .min(1)
        .max(200)
        .refine((v) => Buffer.byteLength(v) <= 72),
    })
    .parse(req.body);
  const admin = await db.admin.findFirst({
    where: { login: { equals: input.login, mode: "insensitive" } },
    include: { role_ref: { select: { name: true } } },
  });
  if (admin) {
    const valid = await bcrypt.compare(input.password, admin.password_hash);
    if (!valid || admin.account_status !== "active" || admin.role_ref?.name !== "admin")
      fail(401, "Неверный логин или пароль");
    const session = await db.adminSession.create({ data: { admin_id: admin.admin_id } });
    setSession(res, admin.admin_id, session.token, "admin");
    res.json(adminIdentity(admin));
    return;
  }
  const user = await db.user.findFirst({
    where: {
      OR: [{ username: input.login }, { email: input.login.toLowerCase() }],
    },
    include: { role_ref: { select: { name: true } } },
  });
  const valid = await bcrypt.compare(
    input.password,
    user?.password_hash ?? dummyHash,
  );
  if (!user || !valid) fail(401, "Неверный логин или пароль");
  if (user.account_status === "banned") {
    const stillBanned = await refreshExpiredBan(user.user_id);
    if (stillBanned) fail(403, await activeBanNotice(user.user_id));
    user.account_status = "active";
  }
  if (user.account_status === "deleted") fail(401, "Неверный логин или пароль");
  const session = await db.userSession.create({
    data: { user_id: user.user_id },
  });
  await recordActivity(user.user_id);
  setSession(res, user.user_id, session.token);
  const { password_hash, email, role_id, ...safe } = user;
  res.json(safe);
});
router.use(["/me", "/auth/logout"], auth);
router.get("/me", async (req, res) => {
  if (isAdminSession(req)) {
    const admin = await db.admin.findUniqueOrThrow({
      where: { admin_id: (req as AuthRequest).aid },
    });
    res.json(adminIdentity(admin));
    return;
  }
  res.json(
    await db.user.findUniqueOrThrow({
      where: { user_id: (req as AuthRequest).uid },
      select: fullUser,
    }),
  );
});
router.post("/auth/logout", async (req, res) => {
  const where = { token: (req as AuthRequest).sid }, data = { ended_at: new Date() };
  if (isAdminSession(req)) await db.adminSession.update({ where, data });
  else await db.userSession.update({ where, data });
  res.clearCookie("session", cookieOptions).status(204).end();
});
router.patch("/me", async (req, res) => {
  const input = z
    .object({
      username,
      bio: z.string().trim().max(2000),
      avatar_upload_id: z.string().uuid().nullable().optional(),
    })
    .parse(req.body);
  const user = await serial(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7391022)`;
    if (await tx.admin.findFirst({
      where: { login: { equals: input.username, mode: "insensitive" } },
    })) fail(409, "Этот ник занят");
    let avatar_url: string | null | undefined;
    if (input.avatar_upload_id) {
      await tx.$queryRaw`SELECT upload_id FROM forum_schema.upload WHERE upload_id=${input.avatar_upload_id}::uuid FOR UPDATE`;
      const upload = await tx.upload.findUnique({
        where: { upload_id: input.avatar_upload_id },
      });
      if (
        !upload ||
        upload.owner_id !== (req as AuthRequest).uid ||
        !upload.file_type.startsWith("image/")
      )
        fail(400, "Выберите собственное изображение");
      avatar_url = `/api/files/${upload.upload_id}`;
    }
    if (input.avatar_upload_id === null) avatar_url = null;
    return tx.user.update({
      where: { user_id: (req as AuthRequest).uid },
      data: { username: input.username, bio: input.bio, avatar_url },
      select: fullUser,
    });
  });
  res.json(user);
});
router.get("/users/:id", async (req, res) => {
  const { id } = await import("./core.js");
  const user = await db.user.findFirst({
    where: { user_id: id(req.params.id), account_status: "active" },
    select: { ...publicUser, role_ref: { select: { name: true } } },
  });
  if (!user) fail(404, "Пользователь не найден");
  res.json(user);
});
