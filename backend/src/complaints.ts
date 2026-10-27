import { Router, type Request } from 'express';
import { z } from 'zod';
import {
  db,
  fail,
  id,
  page,
  staffReader,
  staffActor,
  isAdminSession,
  type AuthRequest,
} from './core.js';

export const complaintRouter = Router();
// Mounted after authentication; never expose report text or hidden evidence publicly.
complaintRouter.use(async (req, _res, next) => {
  if (!(await staffReader(req))) fail(403, 'Недостаточно прав');
  next();
});
const person = {
  user_id: true,
  username: true,
  account_status: true,
  role_ref: { select: { name: true } },
} as const;
const include = {
  reporter_ref: { select: { user_id: true, username: true } },
  reviewed_by_ref: {
    select: {
      admin_id: true,
      login: true,
      account_status: true,
      role_ref: { select: { name: true } },
    },
  },
  reviewed_by_user_ref: { select: person },
  target_user_ref: { select: { ...person, bio: true } },
  target_topic_ref: {
    select: {
      topic_id: true,
      title: true,
      status: true,
      author_ref: { select: person },
      message_topic_id_links: {
        orderBy: { message_id: 'asc' },
        take: 1,
        select: {
          body: true,
          attachment_message_id_links: {
            select: { attachment_id: true, file_name: true, file_url: true },
          },
        },
      },
    },
  },
  target_message_ref: {
    select: {
      message_id: true,
      body: true,
      topic_id: true,
      status: true,
      author_ref: { select: person },
      attachment_message_id_links: {
        select: { attachment_id: true, file_name: true, file_url: true },
      },
    },
  },
  ban_ref: {
    select: {
      ban_id: true,
      reason: true,
      started_at: true,
      ends_at: true,
      unban_date: true,
    },
  },
} as const;
type Case = NonNullable<Awaited<ReturnType<typeof load>>>;
const load = (complaint_id: number) =>
  db.complaint.findUnique({ where: { complaint_id }, include });
function owner(c: Case, req: Request) {
  const r = req as AuthRequest;
  return isAdminSession(req) ? c.reviewed_by === r.aid : c.reviewed_by_user_id === r.uid;
}
function ownerActive(c: Case) {
  return (
    (c.reviewed_by_ref?.account_status === 'active' &&
      c.reviewed_by_ref.role_ref?.name === 'admin') ||
    (c.reviewed_by_user_ref?.account_status === 'active' &&
      c.reviewed_by_user_ref.role_ref?.name === 'moderator')
  );
}
function present(c: Case, req: Request) {
  return {
    ...c,
    target_person:
      c.target_message_ref?.author_ref ?? c.target_topic_ref?.author_ref ?? c.target_user_ref,
    can_review:
      ['pending', 'reviewed'].includes(c.status) &&
      (c.status === 'pending' || owner(c, req) || !ownerActive(c)),
    is_owner: owner(c, req),
  };
}
complaintRouter.get('/', async (req, res) => {
  const p = page(req.query.page);
  const status = req.query.status
    ? z.enum(['pending', 'reviewed', 'resolved', 'rejected']).parse(req.query.status)
    : undefined;
  const where = status ? { status } : {};
  const [items, total] = await db.$transaction([
    db.complaint.findMany({
      where,
      include,
      orderBy: { complaint_id: 'desc' },
      take: 20,
      skip: (p - 1) * 20,
    }),
    db.complaint.count({ where }),
  ]);
  res.json({ items: items.map((c) => present(c, req)), total, page: p, pageSize: 20 });
});
complaintRouter.get('/:id', async (req, res) => {
  const c = await load(id(req.params.id));
  if (!c) fail(404, 'Жалоба не найдена');
  res.json(present(c, req));
});
const changeSchema = z
  .object({
    status: z.enum(['pending', 'reviewed', 'resolved', 'rejected']),
    reason: z.string().trim().min(3).max(2000).optional(),
    content_action: z.enum(['none', 'hide', 'delete']).default('none'),
    ban: z
      .object({
        reason: z.string().trim().min(3).max(500),
        duration_days: z.number().int().min(1).max(3650).nullable(),
      })
      .strict()
      .optional(),
  })
  .strict();
complaintRouter.patch('/:id', async (req, res) => {
  const complaint_id = id(req.params.id);
  const input = changeSchema.parse(req.body);
  const final = ['resolved', 'rejected'].includes(input.status);
  if (final && !input.reason) fail(400, 'Укажите причину решения (от 3 до 2000 символов)');
  if (input.status !== 'resolved' && (input.ban || input.content_action !== 'none'))
    fail(400, 'Санкции допустимы только при подтверждении нарушения');
  const r = req as unknown as AuthRequest;
  // Row locks serialize claims and sanctions. READ COMMITTED ensures a waiter
  // sees the winner's latest state instead of a stale serializable snapshot.
  await db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT complaint_id FROM forum_schema.complaint WHERE complaint_id = ${complaint_id} FOR UPDATE`;
      const c = await tx.complaint.findUnique({ where: { complaint_id }, include });
      if (!c) fail(404, 'Жалоба не найдена');
      if (['resolved', 'rejected'].includes(c.status))
        fail(409, 'По этой жалобе уже принято решение');
      const own = owner(c, req);
      if (c.status === 'reviewed' && !own && ownerActive(c))
        fail(409, 'Жалобу уже рассматривает другой сотрудник');
      const now = new Date();
      const actor = staffActor(req);
      const audit = (action: string, reason: string, target_user_id = c.target_user_id) =>
        tx.moderationEvent.create({
          data: {
            ...actor,
            topic_id: c.target_topic_id,
            message_id: c.target_message_id,
            target_user_id,
            action,
            reason,
          },
        });
      if (input.status === 'reviewed') {
        if (c.status === 'reviewed' && own) return;
        await tx.complaint.update({
          where: { complaint_id },
          data: {
            status: 'reviewed',
            reviewed_by: r.aid ?? null,
            reviewed_by_user_id: isAdminSession(req) ? null : r.uid,
            review_started_at: now,
          },
        });
        await audit('complaint_reviewed', `Жалоба #${complaint_id}: взята на рассмотрение`);
        return;
      }
      if (c.status !== 'reviewed' || !own) fail(409, 'Сначала возьмите жалобу на рассмотрение');
      if (input.status === 'pending') {
        await tx.complaint.update({
          where: { complaint_id },
          data: {
            status: 'pending',
            reviewed_by: null,
            reviewed_by_user_id: null,
            review_started_at: null,
          },
        });
        await audit('complaint_released', `Жалоба #${complaint_id}: возвращена в очередь`);
        return;
      }
      const target =
        c.target_message_ref?.author_ref ?? c.target_topic_ref?.author_ref ?? c.target_user_ref;
      let ban_id: number | null = null;
      if (input.ban) {
        if (!target) fail(409, 'Пользователь, на которого подана жалоба, больше не существует');
        if (target.user_id === r.uid) fail(400, 'Нельзя заблокировать самого себя');
        await tx.$queryRaw`SELECT user_id FROM forum_schema.users WHERE user_id = ${target.user_id} FOR UPDATE`;
        const user = await tx.user.findUniqueOrThrow({
          where: { user_id: target.user_id },
          select: person,
        });
        if (user.role_ref?.name === 'admin') fail(403, 'Нельзя заблокировать администратора');
        if (user.account_status === 'deleted') fail(409, 'Аккаунт уже удалён');
        if (
          await tx.ban.findFirst({
            where: {
              banned_user_id: user.user_id,
              unban_date: null,
              OR: [{ ends_at: null }, { ends_at: { gt: now } }],
            },
          })
        )
          fail(409, 'Пользователь уже заблокирован. Завершите жалобу без повторной блокировки');
        await tx.ban.updateMany({
          where: { banned_user_id: user.user_id, unban_date: null },
          data: { unban_date: now },
        });
        await tx.user.update({
          where: { user_id: user.user_id },
          data: { account_status: 'banned' },
        });
        await tx.userSession.updateMany({
          where: { user_id: user.user_id, ended_at: null },
          data: { ended_at: now },
        });
        const ban = await tx.ban.create({
          data: {
            banned_user_id: user.user_id,
            admin_id: r.aid ?? null,
            moderator_user_id: isAdminSession(req) ? null : r.uid,
            reason: input.ban.reason,
            started_at: now,
            ends_at: input.ban.duration_days
              ? new Date(+now + input.ban.duration_days * 86400000)
              : null,
          },
        });
        ban_id = ban.ban_id;
        await audit('user_banned', `Жалоба #${complaint_id}: ${input.ban.reason}`, user.user_id);
      }
      if (input.content_action !== 'none') {
        const status = input.content_action === 'hide' ? 'hidden' : 'deleted';
        if (c.target_message_id) {
          await tx.message.update({ where: { message_id: c.target_message_id }, data: { status } });
        } else if (c.target_topic_id) {
          await tx.topic.update({ where: { topic_id: c.target_topic_id }, data: { status } });
        } else fail(400, 'У этой жалобы нет материала для скрытия или удаления');
        await audit(
          `complaint_content_${input.content_action}`,
          `Жалоба #${complaint_id}: ${input.reason}`,
        );
      }
      await tx.complaint.update({
        where: { complaint_id },
        data: {
          status: input.status,
          decision_at: now,
          decision_reason: input.reason!,
          content_action: input.content_action,
          ban_id,
        },
      });
      await audit(
        `complaint_${input.status}`,
        `Жалоба #${complaint_id}: ${input.reason}`,
        target?.user_id ?? null,
      );
    },
    { isolationLevel: 'ReadCommitted' },
  );
  const updated = await load(complaint_id);
  res.json(present(updated!, req));
});
