import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import {
  auth,
  isAdminSession,
  staffActor,
  db,
  fail,
  id,
  page,
  serial,
  staffReader,
  currentForumSettings,
  type AuthRequest,
} from "./core.js";
export const router = Router();
const uid = (req: unknown) => (req as AuthRequest).uid;
const include = {
  requester: { select: { user_id: true, username: true } },
  attachments: {
    include: {
      upload_ref: {
        select: { upload_id: true, file_name: true, file_type: true },
      },
    },
  },
} as const;
const statuses = z.enum(["open", "in_progress", "closed"]);
router.get("/support", auth, async (req, res) => {
  const p = page(req.query.page),
    where = { requester_id: uid(req) };
  const [items, total] = await db.$transaction([
    db.supportTicket.findMany({
      where,
      include,
      orderBy: { ticket_id: "desc" },
      skip: (p - 1) * 20,
      take: 20,
    }),
    db.supportTicket.count({ where }),
  ]);
  res.json({ items, total, page: p, pageSize: 20 });
});
router.post(
  "/support",
  auth,
  rateLimit({
    windowMs: 3600000,
    limit: 20,
    message: { error: "Не более 20 обращений в час" },
  }),
  async (req, res) => {
    const input = z
      .object({
        kind: z.enum(["technical", "account", "other"]),
        contact_email: z.string().trim().email().max(255),
        subject: z.string().trim().min(3).max(200),
        body: z.string().trim().min(10).max(5000),
        consent: z.literal(true),
        upload_ids: z.array(z.uuid()).max(5).default([]),
      })
      .parse(req.body);
    const settings = await currentForumSettings();
    if (input.upload_ids.length > settings.max_attachments_per_message)
      fail(400, "Превышен лимит вложений");
    const ticket = await serial(async (tx) => {
      const result = await tx.supportTicket.create({
        data: {
          requester_id: uid(req),
          kind: input.kind,
          contact_email: input.contact_email,
          subject: input.subject,
          body: input.body,
        },
      });
      for (const upload_id of new Set(input.upload_ids)) {
        const up = await tx.upload.findUnique({ where: { upload_id } });
        if (!up || up.owner_id !== uid(req) || up.claimed_at)
          fail(400, "Вложение недоступно или уже использовано");
        await tx.upload.update({
          where: { upload_id },
          data: { claimed_at: new Date() },
        });
        await tx.supportAttachment.create({
          data: { ticket_id: result.ticket_id, upload_id },
        });
      }
      return result;
    });
    res.status(201).json(ticket);
  },
);
router.get("/mod/support", auth, async (req, res) => {
  if (!(await staffReader(req))) fail(403, "Недостаточно прав");
  const p = page(req.query.page),
    status = statuses.default("open").parse(req.query.status),
    where = { status };
  const [items, total] = await db.$transaction([
    db.supportTicket.findMany({
      where,
      include,
      orderBy: { ticket_id: "desc" },
      skip: (p - 1) * 20,
      take: 20,
    }),
    db.supportTicket.count({ where }),
  ]);
  res.json({ items, total, page: p, pageSize: 20 });
});
router.patch("/mod/support/:id", auth, async (req, res) => {
  if (!(await staffReader(req))) fail(403, "Недостаточно прав");
  const ticket_id = id(req.params.id);
  const input = z
    .object({ status: statuses, answer: z.string().trim().min(1).max(5000) })
    .parse(req.body);
  const result = await db.$transaction(async (tx) => {
    const exists = await tx.supportTicket.findUnique({ where: { ticket_id } });
    if (!exists) fail(404, "Обращение не найдено");
    const updated = await tx.supportTicket.update({
      where: { ticket_id },
      data: {
        ...input,
        answered_by: isAdminSession(req) ? null : uid(req),
        answered_by_admin_id: (req as AuthRequest).aid ?? null,
      },
    });
    await tx.moderationEvent.create({
      data: {
        ...staffActor(req),
        target_user_id: exists.requester_id,
        action: "support_reply",
        reason: `Обращение #${ticket_id}: ${input.status}`,
      },
    });
    return updated;
  });
  res.json(result);
});
