import "dotenv/config";
import { PrismaClient, Prisma } from "@prisma/client";
import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
export const db = new PrismaClient();
export const secret = process.env.JWT_SECRET ?? "";
if (secret.length < 32 || secret.startsWith("replace-"))
  throw new Error("Set JWT_SECRET to at least 32 random characters");
export const origin = new URL(
  process.env.FRONTEND_ORIGIN ||
    process.env.RENDER_EXTERNAL_URL ||
    "http://localhost:5173",
).origin;
export const publicUser = {
  user_id: true,
  username: true,
  avatar_url: true,
  bio: true,
  registered_at: true,
  role_ref: { select: { name: true } },
} as const;
export const authorSelect = {
  user_id: true,
  username: true,
  avatar_url: true,
} as const;
export type AuthRequest = Request & { uid: number; sid: string; aid?: number };
// Admin sessions have no users-table identity. uid=0 is never used as a DB key.
export const isAdminSession = (req: unknown) => Boolean((req as AuthRequest).aid);
export function staffActor(req: unknown) {
  const { uid, aid } = req as AuthRequest;
  return aid
    ? { executor_type: "admin", executor_admin_id: aid, executor_user_id: null }
    : { executor_type: "user", executor_user_id: uid, executor_admin_id: null };
}
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function fail(status: number, message: string): never {
  throw new HttpError(status, message);
}
export function id(value: unknown) {
  return z.coerce.number().int().positive().max(2147483647).parse(value);
}
export function page(value: unknown) {
  return z.coerce.number().int().min(1).max(100000).default(1).parse(value);
}
export function owner(actual: number, uid: number) {
  if (actual !== uid) fail(403, "Можно изменять только собственные материалы");
}
export async function refreshExpiredBan(user_id: number): Promise<boolean> {
  const now = new Date();
  const expired = await db.ban.updateMany({
    where: { banned_user_id: user_id, unban_date: null, ends_at: { lte: now } },
    data: { unban_date: now },
  });
  if (expired.count) {
    const active = await db.ban.findFirst({
      where: {
        banned_user_id: user_id,
        unban_date: null,
        OR: [{ ends_at: null }, { ends_at: { gt: now } }],
      },
      select: { ban_id: true },
    });
    if (!active)
      await db.user.updateMany({
        where: { user_id, account_status: "banned" },
        data: { account_status: "active" },
      });
  }
  const user = await db.user.findUnique({
    where: { user_id },
    select: { account_status: true },
  });
  return user?.account_status === "banned";
}
export async function activeBanNotice(user_id: number): Promise<string> {
  const ban = await db.ban.findFirst({
    where: {
      banned_user_id: user_id,
      unban_date: null,
      OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }],
    },
    orderBy: { started_at: "desc" },
    select: { reason: true, ends_at: true },
  });
  if (!ban) return "Аккаунт заблокирован";
  const term = ban.ends_at ? `до ${ban.ends_at.toISOString()}` : "бессрочно";
  return `Аккаунт заблокирован. Причина: ${ban.reason}. Срок: ${term}.`;
}
export async function currentForumSettings() {
  return db.forumSettings.upsert({
    where: { setting_id: 1 },
    create: { setting_id: 1 },
    update: {},
  });
}
export async function recordActivity(user_id: number, token?: string) {
  const now = new Date();
  const day = new Date(now.toISOString().slice(0, 10));
  await db.$transaction([
    db.dailyActivity.upsert({
      where: { user_id_day: { user_id, day } },
      create: { user_id, day },
      update: {},
    }),
    ...(token
      ? [
          db.userSession.update({
            where: { token },
            data: { last_activity: now },
          }),
        ]
      : []),
  ]);
}
async function authenticate(req: Request) {
  const claims = jwt.verify(req.cookies?.session ?? "", secret, {
    algorithms: ["HS256"],
    issuer: "minecraft-forum",
    audience: "forum-web",
  }) as jwt.JwtPayload;
  if (claims.kind === "admin") {
    const aid = id(claims.sub), sid = z.uuid().parse(claims.jti);
    const session = await db.adminSession.findUnique({
      where: { token: sid },
      include: { admin_ref: { include: { role_ref: true } } },
    });
    if (!session || session.admin_id !== aid || session.ended_at ||
        session.admin_ref.account_status !== "active" || session.admin_ref.role_ref?.name !== "admin")
      fail(401, "Войдите в аккаунт администратора");
    await db.adminSession.update({
      where: { token: sid }, data: { last_activity: new Date() },
    });
    Object.assign(req, { uid: 0, aid, sid });
    return;
  }
  if (claims.kind !== undefined && claims.kind !== "user")
    fail(401, "Неверный тип сессии");
  const uid = id(claims.sub),
    sid = z.uuid().parse(claims.jti);
  const session = await db.userSession.findUnique({
    where: { token: sid },
    include: { user_ref: { select: { account_status: true } } },
  });
  if (!session || session.user_id !== uid) fail(401, "Войдите в аккаунт");
  if (
    session.user_ref.account_status === "banned" &&
    (await refreshExpiredBan(uid))
  )
    fail(403, await activeBanNotice(uid));
  if (session.ended_at) fail(401, "Войдите в аккаунт");
  const current = await db.user.findUnique({
    where: { user_id: uid },
    select: { account_status: true },
  });
  if (current?.account_status !== "active") fail(401, "Войдите в аккаунт");
  await recordActivity(uid, sid);
  Object.assign(req, { uid, sid });
}
export async function optionalAuth(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (!req.cookies?.session) return next();
  try {
    await authenticate(req);
    next();
  } catch (e) {
    if (
      e instanceof HttpError ||
      e instanceof jwt.JsonWebTokenError ||
      e instanceof z.ZodError
    ) {
      res.clearCookie("session", cookieOptions);
      next();
    } else next(e);
  }
}
export async function auth(req: Request, res: Response, next: NextFunction) {
  try {
    await authenticate(req);
    const path = req.originalUrl.split("?")[0].replace(/\/+$/, "");
    if (isAdminSession(req) &&
        !(path.startsWith("/api/admin/") || path.startsWith("/api/mod/") ||
          (path === "/api/me" && req.method === "GET") || path === "/api/auth/logout"))
      fail(403, "Аккаунт администратора предназначен только для управления форумом");
    next();
  } catch (e) {
    if (e instanceof HttpError) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    if (e instanceof jwt.JsonWebTokenError || e instanceof z.ZodError) {
      res.status(401).json({ error: "Сессия истекла. Войдите в аккаунт" });
      return;
    }
    next(e);
  }
}
export async function staffReader(req: Request) {
  if (isAdminSession(req)) return true;
  const user_id = (req as Partial<AuthRequest>).uid;
  if (!user_id) return false;
  const user = await db.user.findUnique({
    where: { user_id },
    select: { role_ref: { select: { name: true } } },
  });
  return user?.role_ref?.name === "moderator";
}
export const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/api",
};
export function setSession(res: Response, uid: number, sid: string, kind: "user" | "admin" = "user") {
  const token = jwt.sign({ kind }, secret, {
    subject: String(uid),
    jwtid: sid,
    expiresIn: "24h",
    algorithm: "HS256",
    issuer: "minecraft-forum",
    audience: "forum-web",
  });
  res.cookie("session", token, { ...cookieOptions, maxAge: 86400000 });
}
export async function serial<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === "P2034" &&
        attempt < 3
      )
        continue;
      throw e;
    }
  }
}
export async function visibleTopic(
  tx: Prisma.TransactionClient,
  topic_id: number,
  lock = false,
) {
  if (lock)
    await tx.$queryRaw`SELECT topic_id FROM forum_schema.topic WHERE topic_id=${topic_id} FOR UPDATE`;
  const topic = await tx.topic.findUnique({ where: { topic_id } });
  if (!topic || ["hidden", "deleted"].includes(topic.status))
    fail(404, "Тема не найдена");
  return topic;
}
export const messageInclude = {
  author_ref: { select: authorSelect },
  attachment_message_id_links: {
    select: {
      attachment_id: true,
      file_name: true,
      file_url: true,
      file_type: true,
    },
  },
  reaction_message_id_links: { select: { user_id: true, emoji: true } },
} as const;
export const topicInclude = {
  author_ref: { select: authorSelect },
  category_ref: true,
  topic_tag_topic_id_links: { include: { tag_ref: true } },
  _count: {
    select: { message_topic_id_links: { where: { status: "visible" } } },
  },
} as const;
export const text = z
  .string()
  .trim()
  .min(1, "Введите текст")
  .max(20000, "Максимум 20 000 символов");
export const postInput = z.object({
  body: text,
  upload_ids: z.array(z.uuid()).max(5).default([]),
});
export async function attach(
  tx: Prisma.TransactionClient,
  uid: number,
  message_id: number,
  ids: string[],
) {
  const unique = [...new Set(ids)];
  for (const upload_id of unique) {
    const up = await tx.upload.findUnique({ where: { upload_id } });
    if (!up || up.owner_id !== uid || up.claimed_at)
      fail(400, "Вложение недоступно или уже использовано");
    await tx.upload.update({
      where: { upload_id },
      data: { claimed_at: new Date() },
    });
    await tx.attachment.create({
      data: {
        message_id,
        upload_id,
        file_name: up.file_name,
        file_url: `/api/files/${upload_id}`,
        file_type: up.file_type,
      },
    });
  }
}
