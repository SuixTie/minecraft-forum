import { Router } from "express";
import { z } from "zod";
import {
  auth,
  db,
  id,
  page,
  fail,
  publicUser,
  refreshExpiredBan,
  serial,
  currentForumSettings,
  type AuthRequest,
} from "./core.js";

export const router = Router();
router.use(auth);
const uid = (req: unknown) => (req as AuthRequest).uid;

// ── Role helpers ──────────────────────────────────────────────────────────

async function getRole(req: unknown) {
  const user_id = uid(req);
  const user = await db.user.findUnique({
    where: { user_id },
    select: { role_ref: { select: { name: true } } },
  });
  return user?.role_ref?.name ?? "user";
}

async function requireMod(req: unknown) {
  const role = await getRole(req);
  if (!["moderator", "admin"].includes(role)) fail(403, "Недостаточно прав");
}

async function requireAdmin(req: unknown) {
  const role = await getRole(req);
  if (role !== "admin") fail(403, "Недостаточно прав");
}

// ── Auto-moderation helper (exported for forum.ts) ────────────────────────────

export async function checkBannedWords(text: string): Promise<string | null> {
  const words = await db.bannedWord.findMany({ select: { word: true } });
  const normalized = text.normalize("NFKC").toLocaleLowerCase("ru-RU");
  for (const { word } of words) {
    const needle = word.normalize("NFKC").toLocaleLowerCase("ru-RU");
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const left = /^[\p{L}\p{N}_]/u.test(needle)
      ? String.raw`(?<![\p{L}\p{N}_])`
      : "";
    const right = /[\p{L}\p{N}_]$/u.test(needle)
      ? String.raw`(?![\p{L}\p{N}_])`
      : "";
    if (new RegExp(`${left}${escaped}${right}`, "u").test(normalized))
      return word;
  }
  return null;
}

export async function rejectBannedContent(parts: string[], user_id: number) {
  for (const part of parts) {
    const word = await checkBannedWords(part);
    if (!word) continue;
    const found = await db.bannedWord.findUnique({ where: { word } });
    await db.moderationEvent.create({
      data: {
        executor_type: "system",
        target_user_id: user_id,
        word_id: found?.word_id,
        action: "reject_banned_word",
        reason: "Публикация отклонена автоматической проверкой словаря",
      },
    });
    fail(400, "Текст содержит недопустимое слово");
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// MODERATOR ROUTES
// ═════════════════════════════════════════════════════════════════════════════

router.get("/mod/content", async (req, res) => {
  await requireMod(req);
  const p = page(req.query.page);
  const type = z
    .enum(["topics", "messages"])
    .default("topics")
    .parse(req.query.type);
  const status = z
    .enum(["hidden", "deleted"])
    .default("hidden")
    .parse(req.query.status);
  if (type === "topics") {
    const [items, total] = await db.$transaction([
      db.topic.findMany({
        where: { status },
        orderBy: { topic_id: "desc" },
        take: 20,
        skip: (p - 1) * 20,
        select: {
          topic_id: true,
          title: true,
          status: true,
          created_at: true,
          author_ref: { select: { user_id: true, username: true } },
        },
      }),
      db.topic.count({ where: { status } }),
    ]);
    res.json({ items, total, page: p, pageSize: 20 });
  } else {
    const [items, total] = await db.$transaction([
      db.message.findMany({
        where: { status },
        orderBy: { message_id: "desc" },
        take: 20,
        skip: (p - 1) * 20,
        select: {
          message_id: true,
          topic_id: true,
          body: true,
          status: true,
          created_at: true,
          author_ref: { select: { user_id: true, username: true } },
        },
      }),
      db.message.count({ where: { status } }),
    ]);
    res.json({ items, total, page: p, pageSize: 20 });
  }
});

// List complaints
router.get("/mod/complaints", async (req, res) => {
  await requireMod(req);
  const p = page(req.query.page);
  const statusVal = req.query.status;
  const status = statusVal
    ? z.enum(["pending", "reviewed", "resolved", "rejected"]).parse(statusVal)
    : undefined;
  const where = status ? { status } : {};
  const [items, total] = await db.$transaction([
    db.complaint.findMany({
      where,
      orderBy: { complaint_id: "desc" },
      take: 20,
      skip: (p - 1) * 20,
      include: {
        reporter_ref: { select: { user_id: true, username: true } },
        target_topic_ref: {
          select: { topic_id: true, title: true, status: true },
        },
        target_message_ref: {
          select: {
            message_id: true,
            body: true,
            topic_id: true,
            status: true,
          },
        },
        target_user_ref: { select: { user_id: true, username: true } },
      },
    }),
    db.complaint.count({ where }),
  ]);
  res.json({ items, total, page: p, pageSize: 20 });
});

// Review complaint
router.patch("/mod/complaints/:id", async (req, res) => {
  await requireMod(req);
  const complaint_id = id(req.params.id);
  const status = z
    .enum(["reviewed", "resolved", "rejected"])
    .parse(req.body.status);
  const updated = await db.$transaction(async (tx) => {
    const updated = await tx.complaint.update({
      where: { complaint_id },
      data: { status, reviewed_by_user_id: uid(req) },
    });
    await tx.moderationEvent.create({
      data: {
        executor_type: "user",
        executor_user_id: uid(req),
        topic_id: updated.target_topic_id,
        message_id: updated.target_message_id,
        target_user_id: updated.target_user_id,
        action: `complaint_${status}`,
        reason: `Жалоба #${complaint_id}`,
      },
    });
    return updated;
  });
  res.json(updated);
});

// Update topic status
router.patch("/mod/topics/:id/status", async (req, res) => {
  await requireMod(req);
  const topic_id = id(req.params.id);
  const status = z
    .enum(["open", "closed", "pinned", "hidden", "deleted"])
    .parse(req.body.status);
  const reason = z.string().trim().max(500).optional().parse(req.body.reason);
  const topic = await db.topic.findUnique({ where: { topic_id } });
  if (!topic) fail(404, "Тема не найдена");
  const updated = await db.topic.update({
    where: { topic_id },
    data: status === "pinned" ? { is_pinned: true } : { status },
  });
  await db.moderationEvent.create({
    data: {
      executor_type: "user",
      executor_user_id: uid(req),
      topic_id,
      action: status,
      reason: reason ?? null,
    },
  });
  res.json(updated);
});

// Pin/unpin is independent from whether a topic is open or closed.
router.patch("/mod/topics/:id/pin", async (req, res) => {
  await requireMod(req);
  const topic_id = id(req.params.id);
  const pinned = z.boolean().parse(req.body.pinned);
  const topic = await db.topic.findUnique({ where: { topic_id } });
  if (!topic) fail(404, "Тема не найдена");
  const updated = await db.topic.update({
    where: { topic_id },
    data: { is_pinned: pinned },
  });
  await db.moderationEvent.create({
    data: {
      executor_type: "user",
      executor_user_id: uid(req),
      topic_id,
      action: pinned ? "pin_topic" : "unpin_topic",
    },
  });
  res.json(updated);
});

// Move topic to another category
router.patch("/mod/topics/:id/category", async (req, res) => {
  await requireMod(req);
  const topic_id = id(req.params.id);
  const category_id = z.number().int().positive().parse(req.body.category_id);
  const category = await db.category.findUnique({ where: { category_id } });
  if (!category) fail(400, "Категория не найдена");
  const updated = await db.topic.update({
    where: { topic_id },
    data: { category_id },
  });
  await db.moderationEvent.create({
    data: {
      executor_type: "user",
      executor_user_id: uid(req),
      topic_id,
      action: "move_category",
      reason: `Перемещена в категорию: ${category.name}`,
    },
  });
  res.json(updated);
});

// Update message status
router.patch("/mod/messages/:id/status", async (req, res) => {
  await requireMod(req);
  const message_id = id(req.params.id);
  const status = z
    .enum(["visible", "hidden", "deleted"])
    .parse(req.body.status);
  const reason = z.string().trim().max(500).optional().parse(req.body.reason);
  const msg = await db.message.findUnique({ where: { message_id } });
  if (!msg) fail(404, "Сообщение не найдено");
  const updated = await db.message.update({
    where: { message_id },
    data: { status },
  });
  await db.moderationEvent.create({
    data: {
      executor_type: "user",
      executor_user_id: uid(req),
      message_id,
      action:
        status === "hidden"
          ? "hide_message"
          : status === "deleted"
            ? "delete_message"
            : "restore_message",
      reason: reason ?? null,
    },
  });
  res.json(updated);
});

// List all users (mod+admin)
router.get("/mod/users", async (req, res) => {
  await requireMod(req);
  const bannedRows = await db.user.findMany({
    where: { account_status: "banned" },
    select: { user_id: true },
  });
  await Promise.all(
    bannedRows.map(({ user_id }) => refreshExpiredBan(user_id)),
  );
  const p = page(req.query.page);
  const q = req.query.q ? z.string().trim().max(100).parse(req.query.q) : "";
  const statusFilter = req.query.status
    ? z.enum(["active", "banned", "deleted"]).parse(req.query.status)
    : undefined;
  const where = {
    ...(q ? { username: { contains: q, mode: "insensitive" as const } } : {}),
    ...(statusFilter ? { account_status: statusFilter } : {}),
  };
  const [items, total] = await db.$transaction([
    db.user.findMany({
      where,
      orderBy: { user_id: "desc" },
      take: 20,
      skip: (p - 1) * 20,
      select: {
        ...publicUser,
        account_status: true,
        ban_banned_user_id_links: {
          where: { unban_date: null },
          orderBy: { started_at: "desc" },
          take: 1,
          select: { reason: true, ends_at: true, started_at: true },
        },
      },
    }),
    db.user.count({ where }),
  ]);
  res.json({ items, total, page: p, pageSize: 20 });
});

// Ban user
router.post("/mod/users/:id/ban", async (req, res) => {
  await requireMod(req);
  const target_user_id = id(req.params.id);
  if (target_user_id === uid(req))
    fail(400, "Нельзя заблокировать самого себя");
  const { reason, duration_days } = z
    .object({
      reason: z.string().trim().min(3).max(500),
      duration_days: z.number().int().min(1).max(3650).nullable().optional(),
    })
    .parse(req.body);
  const now = new Date();
  const ends_at = duration_days
    ? new Date(now.getTime() + duration_days * 86400000)
    : null;
  const target = await db.user.findUnique({
    where: { user_id: target_user_id },
    select: { role_ref: { select: { name: true } }, account_status: true },
  });
  if (!target) fail(404, "Пользователь не найден");
  if (target.account_status === "deleted")
    fail(409, "Нельзя заблокировать удалённый аккаунт");
  if (target.role_ref?.name === "admin")
    fail(403, "Нельзя заблокировать администратора");
  const activeBan = await db.ban.findFirst({
    where: {
      banned_user_id: target_user_id,
      unban_date: null,
      OR: [{ ends_at: null }, { ends_at: { gt: now } }],
    },
    select: { ban_id: true },
  });
  if (activeBan) fail(409, "Пользователь уже заблокирован");
  await db.$transaction(async (tx) => {
    await tx.ban.updateMany({
      where: { banned_user_id: target_user_id, unban_date: null },
      data: { unban_date: now },
    });
    await tx.user.update({
      where: { user_id: target_user_id },
      data: { account_status: "banned" },
    });
    await tx.userSession.updateMany({
      where: { user_id: target_user_id, ended_at: null },
      data: { ended_at: now },
    });
    await tx.ban.create({
      data: {
        banned_user_id: target_user_id,
        moderator_user_id: uid(req),
        reason,
        started_at: now,
        ends_at,
      },
    });
    await tx.moderationEvent.create({
      data: {
        executor_type: "user",
        executor_user_id: uid(req),
        target_user_id,
        action: "ban",
        reason,
      },
    });
  });
  res.json({ banned: true, ends_at });
});

// Unban user
router.post("/mod/users/:id/unban", async (req, res) => {
  await requireMod(req);
  const target_user_id = id(req.params.id);
  const now = new Date();
  const target = await db.user.findUnique({
    where: { user_id: target_user_id },
  });
  if (!target) fail(404, "Пользователь не найден");
  if (target.account_status === "deleted")
    fail(409, "Удалённый аккаунт нельзя разблокировать");
  await db.$transaction(async (tx) => {
    await tx.ban.updateMany({
      where: { banned_user_id: target_user_id, unban_date: null },
      data: { unban_date: now },
    });
    await tx.user.update({
      where: { user_id: target_user_id },
      data: { account_status: "active" },
    });
    await tx.moderationEvent.create({
      data: {
        executor_type: "user",
        executor_user_id: uid(req),
        target_user_id,
        action: "unban",
        reason: null,
      },
    });
  });
  res.json({ banned: false });
});

// Recent moderation actions for the staff activity log.
router.get("/mod/events", async (req, res) => {
  await requireMod(req);
  const p = page(req.query.page);
  const [items, total] = await db.$transaction([
    db.moderationEvent.findMany({
      orderBy: { event_id: "desc" },
      take: 20,
      skip: (p - 1) * 20,
      include: {
        executor_user_ref: { select: { user_id: true, username: true } },
        target_user_ref: { select: { user_id: true, username: true } },
        topic_ref: { select: { topic_id: true, title: true } },
      },
    }),
    db.moderationEvent.count(),
  ]);
  res.json({ items, total, page: p, pageSize: 20 });
});

// ═════════════════════════════════════════════════════════════════════════════
// ADMIN ROUTES
// ═════════════════════════════════════════════════════════════════════════════

// Stats
router.get("/admin/stats", async (req, res) => {
  await requireAdmin(req);
  const [users, topics, messages, complaints, bannedUsers] =
    await db.$transaction([
      db.user.count({ where: { account_status: "active" } }),
      db.topic.count({ where: { status: { notIn: ["deleted"] } } }),
      db.message.count({ where: { status: "visible" } }),
      db.complaint.count({ where: { status: "pending" } }),
      db.user.count({ where: { account_status: "banned" } }),
    ]);
  res.json({ users, topics, messages, complaints, bannedUsers });
});

const allowedFileTypes = z.enum([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "application/pdf",
  "application/zip",
  "text/plain",
]);

router.get("/admin/settings", async (req, res) => {
  await requireAdmin(req);
  const settings = await currentForumSettings();
  res.json({
    registration_enabled: settings.registration_enabled,
    allowed_file_types: settings.allowed_file_types,
    max_file_size_mb: settings.max_file_size_mb,
    max_attachments_per_message: settings.max_attachments_per_message,
  });
});

router.patch("/admin/settings", async (req, res) => {
  await requireAdmin(req);
  const input = z
    .object({
      registration_enabled: z.boolean().optional(),
      allowed_file_types: z.array(allowedFileTypes).min(1).max(7).optional(),
      max_file_size_mb: z.number().int().min(1).max(50).optional(),
      max_attachments_per_message: z.number().int().min(1).max(5).optional(),
    })
    .refine((value) => Object.keys(value).length > 0)
    .parse(req.body);
  await currentForumSettings();
  const settings = await db.forumSettings.update({
    where: { setting_id: 1 },
    data: input,
  });
  await db.moderationEvent.create({
    data: {
      executor_type: "user",
      executor_user_id: uid(req),
      action: "update_forum_settings",
      reason: `Изменены параметры: ${Object.keys(input).join(", ")}`,
    },
  });
  res.json({
    registration_enabled: settings.registration_enabled,
    allowed_file_types: settings.allowed_file_types,
    max_file_size_mb: settings.max_file_size_mb,
    max_attachments_per_message: settings.max_attachments_per_message,
  });
});

// Daily unique authenticated users, UTC; one immutable row per user/day.
router.get("/admin/online", async (req, res) => {
  await requireAdmin(req);
  const today = new Date().toISOString().slice(0, 10);
  const first = today.slice(0, 7) + "-01";
  const rows = await db.$queryRaw<{ day: string; count: number }[]>`
    SELECT to_char(days.day, 'YYYY-MM-DD') AS day, COUNT(a.user_id)::int AS count
    FROM generate_series(${first}::date, ${today}::date, interval '1 day') AS days(day)
    LEFT JOIN forum_schema.daily_activity a ON a.day = days.day::date
    GROUP BY days.day ORDER BY days.day
  `;
  const settings = await currentForumSettings();
  const coverageStart = settings.activity_tracking_started_at
    .toISOString()
    .slice(0, 10);
  res.json(
    rows.map((r) => ({ ...r, count: r.day < coverageStart ? null : r.count })),
  );
});

// Assign role to user
router.patch("/admin/users/:id/role", async (req, res) => {
  await requireAdmin(req);
  const target_user_id = id(req.params.id);
  const roleName = z.enum(["user", "moderator", "admin"]).parse(req.body.role);
  const updated = await serial(async (tx) => {
    // Serialize all administrative account transitions, including concurrent demotions.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7391022)`;
    const target = await tx.user.findUnique({
      where: { user_id: target_user_id },
      select: { account_status: true, role_ref: { select: { name: true } } },
    });
    if (!target) fail(404, "Пользователь не найден");
    if (target.account_status !== "active")
      fail(409, "Роль можно менять только активному аккаунту");
    if (target.role_ref?.name === "admin" && roleName !== "admin") {
      const adminCount = await tx.user.count({
        where: { account_status: "active", role_ref: { name: "admin" } },
      });
      if (adminCount <= 1)
        fail(409, "Нельзя снять роль у последнего активного администратора");
    }
    const role = await tx.role.upsert({
      where: { name: roleName },
      create: { name: roleName },
      update: {},
    });
    const result = await tx.user.update({
      where: { user_id: target_user_id },
      data: { role_id: role.role_id },
      select: { ...publicUser, account_status: true },
    });
    await tx.moderationEvent.create({
      data: {
        executor_type: "user",
        executor_user_id: uid(req),
        target_user_id,
        action: "change_role",
        reason: `${target.role_ref?.name ?? "user"} → ${roleName}`,
      },
    });
    return result;
  });
  res.json(updated);
});

router.patch("/admin/users/:id/status", async (req, res) => {
  await requireAdmin(req);
  const target_user_id = id(req.params.id);
  const status = z.enum(["active", "deleted"]).parse(req.body.status);
  const executor_id = uid(req);
  await serial(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7391022)`;
    const target = await tx.user.findUnique({
      where: { user_id: target_user_id },
      select: { account_status: true, role_ref: { select: { name: true } } },
    });
    if (!target) fail(404, "Пользователь не найден");
    if (target.account_status === status) return;
    if (status === "deleted" && target_user_id === executor_id)
      fail(409, "Нельзя удалить собственную учётную запись администратора");
    if (status === "deleted" && target.role_ref?.name === "admin") {
      const count = await tx.user.count({
        where: { account_status: "active", role_ref: { name: "admin" } },
      });
      if (count <= 1)
        fail(409, "Нельзя удалить последнего активного администратора");
    }
    const now = new Date();
    if (status === "active")
      await tx.ban.updateMany({
        where: { banned_user_id: target_user_id, unban_date: null },
        data: { unban_date: now },
      });
    else
      await tx.userSession.updateMany({
        where: { user_id: target_user_id, ended_at: null },
        data: { ended_at: now },
      });
    await tx.user.update({
      where: { user_id: target_user_id },
      data: { account_status: status },
    });
    await tx.moderationEvent.create({
      data: {
        executor_type: "user",
        executor_user_id: executor_id,
        target_user_id,
        action: status === "deleted" ? "delete_account" : "restore_account",
      },
    });
  });
  res.json({ account_status: status });
});

// Admin user list (full, with account_status)
router.get("/admin/users", async (req, res) => {
  await requireAdmin(req);
  const p = page(req.query.page);
  const q = req.query.q ? z.string().trim().max(100).parse(req.query.q) : "";
  const where = q
    ? { username: { contains: q, mode: "insensitive" as const } }
    : {};
  const [items, total] = await db.$transaction([
    db.user.findMany({
      where,
      orderBy: { user_id: "desc" },
      take: 20,
      skip: (p - 1) * 20,
      select: { ...publicUser, account_status: true, email: true },
    }),
    db.user.count({ where }),
  ]);
  res.json({ items, total, page: p, pageSize: 20 });
});

// Category CRUD
router.post("/admin/categories", async (req, res) => {
  await requireAdmin(req);
  const { name, description, sort_order } = z
    .object({
      name: z.string().trim().min(1).max(100),
      description: z.string().trim().max(1000).optional(),
      sort_order: z.number().int().min(0).max(1000000).optional(),
    })
    .parse(req.body);
  const order =
    sort_order ??
    ((await db.category.aggregate({ _max: { sort_order: true } }))._max
      .sort_order ?? 0) + 1;
  const cat = await db.category.create({
    data: { name, description, sort_order: order },
  });
  res.status(201).json(cat);
});

router.patch("/admin/categories/:id", async (req, res) => {
  await requireAdmin(req);
  const category_id = id(req.params.id);
  const { name, description, sort_order } = z
    .object({
      name: z.string().trim().min(1).max(100).optional(),
      description: z.string().trim().max(1000).nullable().optional(),
      sort_order: z.number().int().min(0).max(1000000).optional(),
    })
    .parse(req.body);
  const cat = await db.category.update({
    where: { category_id },
    data: {
      ...(name !== undefined && { name }),
      ...(description !== undefined && { description }),
      ...(sort_order !== undefined && { sort_order }),
    },
  });
  res.json(cat);
});

router.delete("/admin/categories/:id", async (req, res) => {
  await requireAdmin(req);
  const category_id = id(req.params.id);
  const count = await db.topic.count({ where: { category_id } });
  if (count > 0) fail(409, "Нельзя удалить категорию, в которой есть темы");
  await db.category.delete({ where: { category_id } });
  res.status(204).end();
});

// Tag CRUD
router.post("/admin/tags", async (req, res) => {
  await requireAdmin(req);
  const { name, color } = z
    .object({
      name: z.string().trim().min(1).max(50),
      color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
    })
    .parse(req.body);
  const tag = await db.tag.create({ data: { name, color } });
  res.status(201).json(tag);
});

router.patch("/admin/tags/:id", async (req, res) => {
  await requireAdmin(req);
  const tag_id = id(req.params.id);
  const { name, color } = z
    .object({
      name: z.string().trim().min(1).max(50).optional(),
      color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .nullable()
        .optional(),
    })
    .parse(req.body);
  const tag = await db.tag.update({
    where: { tag_id },
    data: {
      ...(name !== undefined && { name }),
      ...(color !== undefined && { color }),
    },
  });
  res.json(tag);
});

router.delete("/admin/tags/:id", async (req, res) => {
  await requireAdmin(req);
  const tag_id = id(req.params.id);
  await db.tag.delete({ where: { tag_id } });
  res.status(204).end();
});

// Banned words CRUD
router.get("/admin/banned-words", async (req, res) => {
  await requireAdmin(req);
  const words = await db.bannedWord.findMany({ orderBy: { word: "asc" } });
  res.json(words);
});

router.post("/admin/banned-words", async (req, res) => {
  await requireAdmin(req);
  const word = z.string().trim().min(1).max(100).parse(req.body.word);
  const created = await db.bannedWord.create({
    data: { word: word.toLowerCase() },
  });
  res.status(201).json(created);
});

router.delete("/admin/banned-words/:id", async (req, res) => {
  await requireAdmin(req);
  const word_id = id(req.params.id);
  await db.bannedWord.delete({ where: { word_id } });
  res.status(204).end();
});
