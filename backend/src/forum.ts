import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import {
  auth,
  optionalAuth,
  staffReader,
  db,
  id,
  page,
  fail,
  owner,
  serial,
  visibleTopic,
  postInput,
  attach,
  currentForumSettings,
  topicInclude,
  messageInclude,
  authorSelect,
  publicUser,
  type AuthRequest,
} from "./core.js";
import { rejectBannedContent } from "./moderation.js";
import { minecraftVersions, validMinecraftVersion } from "./minecraft-versions.js";
import { emojiCatalog, isAllowedReaction } from "./emojis.js";
export const router = Router();
const uid = (req: unknown) => (req as AuthRequest).uid;
const live: Prisma.TopicWhereInput = {
  status: { notIn: ["hidden", "deleted"] },
};
function filters(q: Record<string, unknown>): Prisma.TopicWhereInput {
  const category = q.category ? id(q.category) : undefined,
    tag = q.tag ? id(q.tag) : undefined;
  const edition = q.edition
    ? z.enum(["Java", "Bedrock"]).parse(q.edition)
    : undefined;
  const version = q.version ? z.string().trim().max(20).parse(q.version) : undefined;
  if (version && !validMinecraftVersion(edition, version))
    fail(400, `Неизвестная версия Minecraft${edition ? " " + edition : ""}. Выберите версию из списка`);
  return {
    ...live,
    category_id: category,
    author_id: q.author ? id(q.author) : undefined,
    edition,
    game_version: version,
    topic_tag_topic_id_links: tag ? { some: { tag_id: tag } } : undefined,
  };
}
router.get("/catalog", async (_req, res) => {
  const [categories, tags] = await Promise.all([
    db.category.findMany({
      orderBy: [{ sort_order: "asc" }, { category_id: "asc" }],
      include: {
        _count: { select: { topic_category_id_links: { where: live } } },
      },
    }),
    db.tag.findMany({ orderBy: { name: "asc" } }),
  ]);
  res.json({ categories, tags, gameVersions: minecraftVersions });
});
router.get("/public-settings", async (_req, res) => {
  const settings = await currentForumSettings();
  res.json({
    registration_enabled: settings.registration_enabled,
    allowed_file_types: settings.allowed_file_types,
    max_file_size_mb: settings.max_file_size_mb,
    max_attachments_per_message: settings.max_attachments_per_message,
  });
});
router.get(
  "/topics",
  (req, res, next) =>
    req.query.bookmarks === "true" ? auth(req, res, next) : next(),
  async (req, res) => {
    const p = page(req.query.page),
      q = req.query.q ? z.string().trim().max(200).parse(req.query.q) : "";
    const where: Prisma.TopicWhereInput = {
      ...filters(req.query),
      ...(req.query.bookmarks === "true"
        ? { bookmark_topic_id_links: { some: { user_id: uid(req) } } }
        : {}),
      ...(q ? { title: { contains: q, mode: "insensitive" } } : {}),
    };
    const sort = z
      .enum(["activity", "new", "popular"])
      .default("activity")
      .parse(req.query.sort);
    const orderBy: Prisma.TopicOrderByWithRelationInput[] =
      sort === "new"
        ? [{ is_pinned: "desc" }, { created_at: "desc" }, { topic_id: "desc" }]
        : sort === "popular"
          ? [
              { is_pinned: "desc" },
              { message_topic_id_links: { _count: "desc" } },
              { topic_id: "desc" },
            ]
          : [
              { is_pinned: "desc" },
              { last_activity_at: "desc" },
              { topic_id: "desc" },
            ];
    const [items, total] = await db.$transaction([
      db.topic.findMany({
        where,
        include: topicInclude,
        orderBy,
        take: 15,
        skip: (p - 1) * 15,
      }),
      db.topic.count({ where }),
    ]);
    res.json({ items, total, page: p, pageSize: 15 });
  },
);
router.get("/search", async (req, res) => {
  const q = z.string().trim().min(1).max(200).parse(req.query.q),
    p = page(req.query.page),
    where = filters(req.query);
  const type = z
      .enum(["topics", "messages", "users"])
      .default("topics")
      .parse(req.query.type),
    skip = (p - 1) * 15;
  if (type === "users") {
    const w: Prisma.UserWhereInput = {
      account_status: "active",
      username: { contains: q, mode: "insensitive" },
    };
    const [items, total] = await db.$transaction([
      db.user.findMany({
        where: w,
        select: publicUser,
        take: 15,
        skip,
        orderBy: { username: "asc" },
      }),
      db.user.count({ where: w }),
    ]);
    res.json({ items, total, page: p, pageSize: 15 });
  } else if (type === "messages") {
    const w: Prisma.MessageWhereInput = {
      status: "visible",
      body: { contains: q, mode: "insensitive" },
      topic_ref: where,
    };
    const [items, total] = await db.$transaction([
      db.message.findMany({
        where: w,
        select: {
          message_id: true,
          topic_id: true,
          body: true,
          created_at: true,
          author_ref: { select: authorSelect },
          topic_ref: { select: { title: true } },
        },
        take: 15,
        skip,
        orderBy: { message_id: "desc" },
      }),
      db.message.count({ where: w }),
    ]);
    res.json({ items, total, page: p, pageSize: 15 });
  } else {
    const w: Prisma.TopicWhereInput = {
      ...where,
      title: { contains: q, mode: "insensitive" },
    };
    const [items, total] = await db.$transaction([
      db.topic.findMany({
        where: w,
        include: topicInclude,
        take: 15,
        skip,
        orderBy: { topic_id: "desc" },
      }),
      db.topic.count({ where: w }),
    ]);
    res.json({ items, total, page: p, pageSize: 15 });
  }
});
router.post("/topics", auth, async (req, res) => {
  const input = postInput
    .extend({
      title: z.string().trim().min(3).max(255),
      category_id: z.number().int().positive(),
      tag_ids: z.array(z.number().int().positive()).max(5).default([]),
      game_version: z.string().trim().max(20).default(""),
      edition: z.enum(["Java", "Bedrock"]),
    })
    .parse(req.body);
  if (!validMinecraftVersion(input.edition, input.game_version))
    fail(400, `Неизвестная версия Minecraft ${input.edition}. Выберите версию из списка`);
  // Auto-moderation
  await rejectBannedContent([input.title, input.body], uid(req));
  const settings = await currentForumSettings();
  if (input.upload_ids.length > settings.max_attachments_per_message)
    fail(
      400,
      `Не более ${settings.max_attachments_per_message} вложений к сообщению`,
    );
  const result = await serial(async (tx) => {
    if (
      !(await tx.category.findUnique({
        where: { category_id: input.category_id },
      }))
    )
      fail(400, "Категория не найдена");
    const tags = [...new Set(input.tag_ids)];
    if (
      (await tx.tag.count({ where: { tag_id: { in: tags } } })) !== tags.length
    )
      fail(400, "Тег не найден");
    const topic = await tx.topic.create({
      data: {
        author_id: uid(req),
        category_id: input.category_id,
        title: input.title,
        game_version: input.game_version || null,
        edition: input.edition,
        tag_id: tags[0] ?? null,
        topic_tag_topic_id_links: {
          create: tags.map((tag_id) => ({ tag_id })),
        },
      },
    });
    const post = await tx.message.create({
      data: { topic_id: topic.topic_id, author_id: uid(req), body: input.body },
    });
    await attach(tx, uid(req), post.message_id, input.upload_ids);
    return topic;
  });
  res.status(201).json(result);
});
router.get("/topics/:id", optionalAuth, async (req, res) => {
  const topic_id = id(req.params.id),
    p = page(req.query.page);
  const inspect = await staffReader(req);
  const result = await db.$transaction(
    async (tx) => {
      if (!inspect) await visibleTopic(tx, topic_id);
      const topic = await tx.topic.findUnique({
        where: { topic_id },
        include: topicInclude,
      });
      if (!topic) fail(404, "Тема не найдена");
      const roots = await tx.message.findMany({
        where: { topic_id, parent_message_id: null },
        orderBy: { message_id: "asc" },
        take: 10,
        skip: (p - 1) * 10,
        select: { message_id: true },
      });
      let messages: unknown[] = [];
      if (roots.length) {
        const ids = await tx.$queryRaw<{ message_id: number }[]>(
          Prisma.sql`WITH RECURSIVE tree AS (SELECT message_id FROM forum_schema.message WHERE message_id IN (${Prisma.join(roots.map((x) => x.message_id))}) UNION ALL SELECT m.message_id FROM forum_schema.message m JOIN tree p ON m.parent_message_id=p.message_id WHERE m.topic_id=${topic_id}) SELECT message_id FROM tree`,
        );
        const rows = await tx.message.findMany({
          where: { message_id: { in: ids.map((x) => x.message_id) } },
          include: messageInclude,
          orderBy: { message_id: "asc" },
        });
        messages = rows.map((x) =>
          x.status === "visible" || inspect
            ? x
            : {
                ...x,
                body:
                  x.status === "hidden"
                    ? "Сообщение скрыто модератором"
                    : "Сообщение удалено",
                author_ref: null,
                attachment_message_id_links: [],
                reaction_message_id_links: [],
              },
        );
      }
      const currentUserId = (req as Partial<AuthRequest>).uid;
      const [total, bookmark, subscription] = await Promise.all([
        tx.message.count({ where: { topic_id, parent_message_id: null } }),
        currentUserId
          ? tx.bookmark.findUnique({
              where: { user_id_topic_id: { user_id: currentUserId, topic_id } },
            })
          : null,
        currentUserId
          ? tx.subscription.findUnique({
              where: { user_id_topic_id: { user_id: currentUserId, topic_id } },
            })
          : null,
      ]);
      const initial = await tx.message.findFirst({
        where: { topic_id },
        orderBy: { message_id: "asc" },
        select: { message_id: true },
      });
      return {
        topic,
        messages,
        total,
        page: p,
        pageSize: 10,
        initial_message_id: initial?.message_id,
        bookmarked: !!bookmark,
        subscribed: !!subscription,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
  res.json(result);
});
router.get("/topics/:id/locate/:message", optionalAuth, async (req, res) => {
  const topic_id = id(req.params.id),
    message_id = id(req.params.message);
  if (!(await staffReader(req))) await visibleTopic(db, topic_id);
  const ancestors = await db.$queryRaw<
    { message_id: number }[]
  >`WITH RECURSIVE chain AS (SELECT message_id,parent_message_id FROM forum_schema.message WHERE topic_id=${topic_id} AND message_id=${message_id} UNION ALL SELECT p.message_id,p.parent_message_id FROM forum_schema.message p JOIN chain c ON c.parent_message_id=p.message_id WHERE p.topic_id=${topic_id}) SELECT message_id FROM chain WHERE parent_message_id IS NULL`;
  if (!ancestors[0]) fail(404, "Сообщение не найдено");
  const before = await db.message.count({
    where: {
      topic_id,
      parent_message_id: null,
      message_id: { lt: ancestors[0].message_id },
    },
  });
  res.json({ page: Math.floor(before / 10) + 1 });
});
router.patch("/topics/:id", auth, async (req, res) => {
  const title = z.string().trim().min(3).max(255).parse(req.body.title);
  const topic_id = id(req.params.id);
  await rejectBannedContent([title], uid(req));
  const updated = await serial(async (tx) => {
    const topic = await visibleTopic(tx, topic_id, true);
    owner(topic.author_id, uid(req));
    return tx.topic.update({ where: { topic_id }, data: { title } });
  });
  res.json(updated);
});
router.delete("/topics/:id", auth, async (req, res) => {
  const topic_id = id(req.params.id);
  await serial(async (tx) => {
    const topic = await visibleTopic(tx, topic_id, true);
    owner(topic.author_id, uid(req));
    await tx.topic.update({ where: { topic_id }, data: { status: "deleted" } });
  });
  res.status(204).end();
});
router.post("/topics/:id/messages", auth, async (req, res) => {
  const topic_id = id(req.params.id),
    input = postInput
      .extend({
        parent_message_id: z.number().int().positive().nullable().default(null),
      })
      .parse(req.body);
  // Auto-moderation
  await rejectBannedContent([input.body], uid(req));
  const settings = await currentForumSettings();
  if (input.upload_ids.length > settings.max_attachments_per_message)
    fail(
      400,
      `Не более ${settings.max_attachments_per_message} вложений к сообщению`,
    );
  const message = await serial(async (tx) => {
    const topic = await visibleTopic(tx, topic_id, true);
    if (topic.status === "closed") fail(409, "Тема закрыта");
    let parentAuthor: number | undefined;
    if (input.parent_message_id) {
      const parent = await tx.message.findUnique({
        where: { message_id: input.parent_message_id },
      });
      if (
        !parent ||
        parent.topic_id !== topic_id ||
        parent.status !== "visible"
      )
        fail(400, "Родительское сообщение недоступно");
      parentAuthor = parent.author_id;
      const chain = await tx.$queryRaw<
        { message_id: number }[]
      >`WITH RECURSIVE chain AS (SELECT message_id,parent_message_id FROM forum_schema.message WHERE message_id=${input.parent_message_id} UNION ALL SELECT p.message_id,p.parent_message_id FROM forum_schema.message p JOIN chain c ON c.parent_message_id=p.message_id) SELECT message_id FROM chain`;
      if (chain.length >= 20)
        fail(
          400,
          "Максимум 20 уровней ответов. Ответьте на более раннее сообщение",
        );
    }
    const msg = await tx.message.create({
      data: {
        topic_id,
        parent_message_id: input.parent_message_id,
        body: input.body,
        author_id: uid(req),
      },
    });
    await attach(tx, uid(req), msg.message_id, input.upload_ids);
    await tx.topic.update({
      where: { topic_id },
      data: { last_activity_at: new Date() },
    });
    const subscribers = await tx.subscription.findMany({
      where: { topic_id },
      select: { user_id: true },
    });
    const recipients = new Set(subscribers.map((x) => x.user_id));
    if (parentAuthor) recipients.add(parentAuthor);
    recipients.delete(uid(req));
    if (recipients.size)
      await tx.notification.createMany({
        data: [...recipients].map((recipient_id) => ({
          recipient_id,
          topic_id,
          message_id: msg.message_id,
          type: recipient_id === parentAuthor ? "reply" : "topic_reply",
        })),
      });
    return msg;
  });
  res.status(201).json(message);
});
async function ownMessage(
  tx: Prisma.TransactionClient,
  message_id: number,
  user_id: number,
) {
  const message = await tx.message.findUnique({ where: { message_id } });
  if (!message || message.status !== "visible")
    fail(404, "Сообщение не найдено");
  const topic = await visibleTopic(tx, message.topic_id, true);
  owner(message.author_id, user_id);
  if (topic.status === "closed") fail(409, "Тема закрыта");
  return message;
}
router.patch("/messages/:id", auth, async (req, res) => {
  const message_id = id(req.params.id),
    input = postInput.parse(req.body);
  // Auto-moderation
  await rejectBannedContent([input.body], uid(req));
  const settings = await currentForumSettings();
  const updated = await serial(async (tx) => {
    await ownMessage(tx, message_id, uid(req));
    const current = await tx.attachment.count({ where: { message_id } });
    if (
      input.upload_ids.length > 0 &&
      current + input.upload_ids.length > settings.max_attachments_per_message
    )
      fail(
        400,
        `Не более ${settings.max_attachments_per_message} вложений к сообщению`,
      );
    await attach(tx, uid(req), message_id, input.upload_ids);
    return tx.message.update({
      where: { message_id },
      data: { body: input.body, updated_at: new Date() },
    });
  });
  res.json(updated);
});
router.delete("/messages/:id", auth, async (req, res) => {
  const message_id = id(req.params.id);
  await serial(async (tx) => {
    const m = await ownMessage(tx, message_id, uid(req));
    const first = await tx.message.findFirst({
      where: { topic_id: m.topic_id },
      orderBy: { message_id: "asc" },
    });
    if (first?.message_id === message_id)
      fail(409, "Первое сообщение удаляется вместе с темой");
    await tx.message.update({
      where: { message_id },
      data: { status: "deleted", body: "", updated_at: new Date() },
    });
  });
  res.status(204).end();
});
router.delete("/attachments/:id", auth, async (req, res) => {
  const attachment_id = id(req.params.id);
  await serial(async (tx) => {
    const a = await tx.attachment.findUnique({ where: { attachment_id } });
    if (!a) fail(404, "Вложение не найдено");
    await ownMessage(tx, a.message_id, uid(req));
    await tx.attachment.delete({ where: { attachment_id } });
  });
  res.status(204).end();
});
router.get("/emoji-catalog", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.json(emojiCatalog);
});
router.post("/messages/:id/reactions", auth, async (req, res) => {
  const message_id = id(req.params.id),
    emoji = z.string().max(32).refine(isAllowedReaction, "Выберите эмодзи из списка реакций").parse(req.body.emoji);
  const active = await serial(async (tx) => {
    const m = await tx.message.findUnique({ where: { message_id } });
    if (!m || m.status !== "visible") fail(404, "Сообщение не найдено");
    await visibleTopic(tx, m.topic_id, true);
    const key = { message_id, user_id: uid(req), emoji };
    const current = await tx.reaction.findUnique({
      where: { message_id_user_id_emoji: key },
    });
    if (current) {
      await tx.reaction.delete({ where: { reaction_id: current.reaction_id } });
      return false;
    }
    await tx.reaction.create({ data: key });
    return true;
  });
  res.json({ active });
});
for (const kind of ["bookmark", "subscription"] as const) {
  router.put(`/topics/:id/${kind}`, auth, async (req, res) => {
    const topic_id = id(req.params.id),
      active = z.boolean().parse(req.body.active);
    await serial(async (tx) => {
      await visibleTopic(tx, topic_id, true);
      const key = { user_id: uid(req), topic_id };
      if (kind === "bookmark") {
        if (active)
          await tx.bookmark.upsert({
            where: { user_id_topic_id: key },
            create: key,
            update: {},
          });
        else await tx.bookmark.deleteMany({ where: key });
      } else {
        if (active)
          await tx.subscription.upsert({
            where: { user_id_topic_id: key },
            create: key,
            update: {},
          });
        else await tx.subscription.deleteMany({ where: key });
      }
    });
    res.json({ active });
  });
}
router.get("/notifications", auth, async (req, res) => {
  const p = page(req.query.page),
    where = { recipient_id: uid(req) };
  const [items, total, unread] = await db.$transaction([
    db.notification.findMany({
      where,
      orderBy: { notification_id: "desc" },
      take: 20,
      skip: (p - 1) * 20,
      include: { topic_ref: { select: { title: true, status: true } } },
    }),
    db.notification.count({ where }),
    db.notification.count({ where: { ...where, read_at: null } }),
  ]);
  res.json({
    items: items.map((n) =>
      n.topic_ref && ["hidden", "deleted"].includes(n.topic_ref.status)
        ? { ...n, topic_ref: null, topic_id: null, message_id: null }
        : n,
    ),
    total,
    unread,
    page: p,
    pageSize: 20,
  });
});
router.patch("/notifications/:id/read", auth, async (req, res) => {
  const result = await db.notification.updateMany({
    where: { notification_id: id(req.params.id), recipient_id: uid(req) },
    data: { read_at: new Date() },
  });
  if (!result.count) fail(404, "Уведомление не найдено");
  res.status(204).end();
});
router.post("/notifications/read-all", auth, async (req, res) => {
  await db.notification.updateMany({
    where: { recipient_id: uid(req), read_at: null },
    data: { read_at: new Date() },
  });
  res.status(204).end();
});
router.post("/complaints", auth, async (req, res) => {
  const input = z
    .object({
      target_type: z.enum(["topic", "message", "user"]),
      target_id: z.number().int().positive(),
      reason: z.string().trim().min(3).max(100),
      explanation: z.string().trim().max(3000).default(""),
    })
    .parse(req.body);
  const result = await serial(async (tx) => {
    const reporter_id = uid(req);
    if (input.target_type === "topic") {
      const topic = await visibleTopic(tx, input.target_id);
      if (topic.author_id === reporter_id)
        fail(400, "Нельзя пожаловаться на собственную тему");
    }
    if (input.target_type === "message") {
      const m = await tx.message.findUnique({
        where: { message_id: input.target_id },
      });
      if (!m || m.status !== "visible") fail(404, "Сообщение не найдено");
      await visibleTopic(tx, m.topic_id);
      if (m.author_id === reporter_id)
        fail(400, "Нельзя пожаловаться на собственное сообщение");
    }
    if (input.target_type === "user") {
      if (input.target_id === reporter_id)
        fail(400, "Нельзя пожаловаться на самого себя");
      if (
        !(await tx.user.findFirst({
          where: { user_id: input.target_id, account_status: "active" },
        }))
      )
        fail(404, "Пользователь не найден");
    }
    return tx.complaint.create({
      data: {
        reporter_id,
        reason: input.reason,
        explanation: input.explanation,
        [`target_${input.target_type}_id`]: input.target_id,
      },
      select: { complaint_id: true, status: true },
    });
  });
  res.status(201).json(result);
});
