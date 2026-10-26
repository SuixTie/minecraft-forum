import { Router } from "express";
import bcrypt from "bcrypt";
import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Prisma, RegistrationChallenge } from '@prisma/client';
import { registrationMailer, mailConfiguration } from './registration-mail.js';
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import {
  db,
  secret,
  auth,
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

const verificationLimit = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 60,
  standardHeaders: "draft-8", legacyHeaders: false,
  message: { error: "Слишком много попыток. Попробуйте через 15 минут" },
});
const registrationInput = z.object({ username, email: z.string().trim().email().max(255), password });
const challengeInput = z.object({ challenge_id: z.string().uuid() });
const codeDigest = (id: string, code: string) =>
  createHmac('sha256', secret).update(`registration:${id}:${code}`).digest('hex');
async function registrationAllowed() {
  if (!(await currentForumSettings()).registration_enabled)
    fail(403, "Регистрация временно отключена администратором");
}
async function available(tx: Prisma.TransactionClient, name: string, email: string) {
  if (await tx.user.findFirst({ where: { OR: [{ username: name }, { email }] }, select: { user_id: true } }))
    fail(409, 'Ник или email уже используется');
}
async function issueCode(tx: Prisma.TransactionClient, input: { username: string; email: string; password_hash: string }, previous: RegistrationChallenge | null) {
  const now = new Date();
  if (previous && now.getTime() - previous.sent_at.getTime() < 60000)
    fail(429, 'Повторный код можно запросить через 60 секунд');
  const sameWindow = previous && now.getTime() - previous.window_started_at.getTime() < 3600000;
  if (sameWindow && previous.send_count >= 5)
    fail(429, 'Лимит писем для этого адреса исчерпан. Попробуйте через час');
  const dailyLimit = Number(process.env.REGISTRATION_EMAIL_DAILY_LIMIT ?? 280);
  if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 300)
    fail(503, 'Некорректная настройка лимита писем');
  const day = new Date(now); day.setUTCHours(0, 0, 0, 0);
  await tx.registrationMailQuota.upsert({ where: { day }, create: { day }, update: {} });
  const quota = await tx.registrationMailQuota.updateMany({
    where: { day, sent_count: { lt: dailyLimit } }, data: { sent_count: { increment: 1 } },
  });
  if (!quota.count) fail(429, 'Дневной лимит писем исчерпан. Попробуйте завтра');
  const challenge_id = randomUUID(), code = String(randomInt(1000000)).padStart(6, '0');
  const row = await tx.registrationChallenge.upsert({
    where: { email: input.email },
    create: { ...input, challenge_id, code_digest: codeDigest(challenge_id, code), expires_at: new Date(+now + 600000), sent_at: now, window_started_at: now },
    update: { ...input, challenge_id, code_digest: codeDigest(challenge_id, code), expires_at: new Date(+now + 600000), sent_at: now,
      window_started_at: sameWindow ? previous!.window_started_at : now,
      send_count: sameWindow ? previous!.send_count + 1 : 1, attempts: 0, consumed_at: null },
  });
  // A failed transport rolls back the challenge and quota; no session is issued.
  await registrationMailer.send(input.email, code);
  return { challenge_id: row.challenge_id, expires_at: row.expires_at, resend_after: 60 };
}
router.post("/auth/register", limit, async (req, res) => {
  const input = registrationInput.parse(req.body);
  await registrationAllowed();
  mailConfiguration(); // Fail closed, including in development: no debug-code response.
  const email = input.email.toLowerCase();
  const hash = await bcrypt.hash(input.password, 12);
  const result = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${email}, 7361))`;
    await available(tx, input.username, email);
    const previous = await tx.registrationChallenge.findUnique({ where: { email } });
    return issueCode(tx, { username: input.username, email, password_hash: hash }, previous);
  }, { timeout: 20000 });
  res.setHeader('Cache-Control', 'no-store');
  res.status(202).json(result);
});
router.post('/auth/register/resend', limit, async (req, res) => {
  const input = challengeInput.parse(req.body);
  await registrationAllowed();
  mailConfiguration();
  const result = await db.$transaction(async (tx) => {
    const candidate = await tx.registrationChallenge.findUnique({ where: input });
    if (!candidate) fail(400, 'Запрос регистрации недействителен. Заполните форму заново');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${candidate.email}, 7361))`;
    const row = await tx.registrationChallenge.findUnique({ where: input });
    if (!row || row.consumed_at) fail(400, 'Запрос регистрации недействителен. Заполните форму заново');
    await available(tx, row.username, row.email);
    return issueCode(tx, row, row);
  }, { timeout: 20000 });
  res.setHeader('Cache-Control', 'no-store');
  res.status(202).json(result);
});
router.post('/auth/register/verify', verificationLimit, async (req, res) => {
  const input = challengeInput.extend({ code: z.string().regex(/^\d{6}$/, 'Введите 6 цифр из письма') }).parse(req.body);
  await registrationAllowed();
  const result = await db.$transaction(async (tx) => {
    // Row lock makes attempts durable and prevents concurrent replay creating sessions.
    await tx.$queryRaw`SELECT challenge_id FROM forum_schema.registration_challenge WHERE challenge_id=${input.challenge_id}::uuid FOR UPDATE`;
    const row = await tx.registrationChallenge.findUnique({ where: { challenge_id: input.challenge_id } });
    if (!row || row.consumed_at) return { error: 'Код недействителен или уже использован' };
    if (+row.expires_at <= Date.now()) return { error: 'Код истёк. Запросите новый' };
    if (row.attempts >= 5) return { error: 'Лимит попыток исчерпан. Запросите новый код' };
    const equal = timingSafeEqual(Buffer.from(row.code_digest, 'hex'), Buffer.from(codeDigest(row.challenge_id, input.code), 'hex'));
    if (!equal) {
      await tx.registrationChallenge.update({ where: { challenge_id: row.challenge_id }, data: { attempts: { increment: 1 } } });
      return { error: 'Неверный код подтверждения' };
    }
    await available(tx, row.username, row.email);
    const role = await tx.role.upsert({ where: { name: 'user' }, create: { name: 'user', description: 'Зарегистрированный пользователь' }, update: {} });
    const user = await tx.user.create({
      data: { username: row.username, email: row.email, password_hash: row.password_hash, role_id: role.role_id, email_verified_at: new Date() }, select: fullUser,
    });
    const session = await tx.userSession.create({ data: { user_id: user.user_id } });
    // Remove the pending password hash and code digest once used, retain the cooldown row.
    await tx.registrationChallenge.update({ where: { challenge_id: row.challenge_id }, data: { consumed_at: new Date(), password_hash: '', code_digest: '' } });
    return { user, session };
  });
  res.setHeader('Cache-Control', 'no-store');
  if ('error' in result) fail(400, result.error!);
  await recordActivity(result.user.user_id);
  setSession(res, result.user.user_id, result.session.token);
  res.status(201).json(result.user);
});
// A dummy bcrypt comparison avoids skipping the expensive verification for unknown accounts.
const dummyHash = await bcrypt.hash("not-a-real-account-password", 12);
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
router.get("/me", async (req, res) =>
  res.json(
    await db.user.findUniqueOrThrow({
      where: { user_id: (req as AuthRequest).uid },
      select: fullUser,
    }),
  ),
);
router.post("/auth/logout", async (req, res) => {
  await db.userSession.update({
    where: { token: (req as AuthRequest).sid },
    data: { ended_at: new Date() },
  });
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
