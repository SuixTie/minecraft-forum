import { mockEmailProvider, deliveries } from './mail-fixture.js';
mockEmailProvider();
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Use a separate _test database');
process.env.DATABASE_URL = url;
process.env.JWT_SECRET = 'staff-tests-only-secret-at-least-32-characters';
process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
process.env.UPLOAD_DIR = '/tmp/minecraft-forum-staff-test-uploads';
const { app } = await import('../src/app.js');
const { db, recordActivity } = await import('../src/core.js');
const { checkBannedWords } = await import('../src/moderation.js');
const admin = request.agent(app), mod = request.agent(app), user = request.agent(app), victim = request.agent(app);
const origin = 'http://localhost:5173', password = 'Integration-test-password-123';
type Agent = typeof admin;
const post = (a: Agent, p: string, body: unknown) => a.post('/api' + p).set('Origin', origin).send(body);
const patch = (a: Agent, p: string, body: unknown) => a.patch('/api' + p).set('Origin', origin).send(body);
const del = (a: Agent, p: string) => a.delete('/api' + p).set('Origin', origin);
let adminId: number, modId: number, userId: number, victimId: number, category: number, secondCategory: number, topic: number, message: number, complaint: number, fileUrl: string;
before(async () => {
  await db.$executeRawUnsafe('TRUNCATE forum_schema.registration_challenge, forum_schema.registration_mail_quota, forum_schema.role, forum_schema.users, forum_schema.category, forum_schema.tag, forum_schema.forum_settings, forum_schema.banned_words RESTART IDENTITY CASCADE');
  category = (await db.category.create({ data: { name: 'Основной раздел' } })).category_id;
  secondCategory = (await db.category.create({ data: { name: 'Второй раздел' } })).category_id;
  for (const [a, name, role] of [[admin, 'Admin', 'admin'], [mod, 'Moderator', 'moderator'], [user, 'Player', 'user'], [victim, 'Visitor', 'user']] as const) {
    const start = await post(a, '/auth/register', { username: name, email: `${name.toLowerCase()}@example.test`, password }).expect(202);
    const r = await post(a, '/auth/register/verify', { challenge_id: start.body.challenge_id, code: deliveries.at(-1)!.code }).expect(201);
    const row = await db.role.upsert({ where: { name: role }, create: { name: role }, update: {} });
    await db.user.update({ where: { user_id: r.body.user_id }, data: { role_id: row.role_id } });
    if (role === 'admin') adminId = r.body.user_id;
    else if (role === 'moderator') modId = r.body.user_id;
    else if (name === 'Player') userId = r.body.user_id;
    else victimId = r.body.user_id;
  }
  topic = (await post(user, '/topics', { title: 'Тема для проверки', body: 'Исходное сообщение', category_id: category, edition: 'Java' }).expect(201)).body.topic_id;
  message = (await post(victim, `/topics/${topic}/messages`, { body: 'Ответ на проверку' }).expect(201)).body.message_id;
});
after(async () => { await db.$disconnect(); });

test('RBAC rejects guest mutations, regular users and moderator administration', async () => {
  await post(request.agent(app), '/topics', {}).expect(401);
  for (const p of ['/mod/complaints', '/mod/content', '/mod/events', '/admin/stats', '/admin/settings', '/admin/users', '/admin/online']) {
    await request(app).get('/api' + p).expect(401);
    await user.get('/api' + p).expect(403);
  }
  await mod.get('/api/mod/complaints').expect(200);
  await mod.get('/api/admin/settings').expect(403);
  await patch(mod, `/admin/users/${userId}/role`, { role: 'admin' }).expect(403);
});
test('Public reading and search work with missing, invalid or revoked cookies', async () => {
  for (const cookie of ['', 'session=invalid.jwt.cookie']) {
    let r = request(app).get(`/api/topics/${topic}`);
    if (cookie) r = r.set('Cookie', cookie);
    const response = await r.expect(200);
    assert.equal(response.body.bookmarked, false);
    assert.ok(!('password_hash' in response.body.topic.author_ref));
  }
  await request(app).get('/api/search?q=Тема&type=topics').expect(200);
  await request(app).get('/api/users/' + userId).expect(200);
});
test('Moderator hides and inspects messages without leaking text or attachments publicly', async () => {
  const up = await victim.post('/api/uploads').set('Origin', origin).attach('file', Buffer.from('private review attachment'), 'review.txt').expect(201);
  fileUrl = up.body.url;
  const added = await post(victim, `/topics/${topic}/messages`, { body: 'Скрываемый текст', upload_ids: [up.body.upload_id] }).expect(201);
  const id = added.body.message_id;
  await patch(mod, `/mod/messages/${id}/status`, { status: 'hidden', reason: 'Проверка' }).expect(200);
  const guest = await request(app).get(`/api/topics/${topic}`).expect(200);
  assert.ok(!JSON.stringify(guest.body).includes('Скрываемый текст'));
  await request(app).get(fileUrl).expect(404);
  await mod.get(fileUrl).expect(200);
  const review = await mod.get(`/api/topics/${topic}`).expect(200);
  assert.equal(review.body.messages.find((m: { message_id: number }) => m.message_id === id).body, 'Скрываемый текст');
  const queue = await mod.get('/api/mod/content?type=messages&status=hidden').expect(200);
  assert.ok(queue.body.items.some((m: { message_id: number }) => m.message_id === id));
  await patch(mod, `/mod/messages/${id}/status`, { status: 'visible' }).expect(200);
  await request(app).get(fileUrl).expect(200);
});
test('Pin state survives closing, hiding and moving a topic', async () => {
  await patch(mod, `/mod/topics/${topic}/pin`, { pinned: true }).expect(200);
  await patch(mod, `/mod/topics/${topic}/status`, { status: 'closed' }).expect(200);
  await post(user, `/topics/${topic}/messages`, { body: 'Не должно публиковаться' }).expect(409);
  assert.equal((await mod.get(`/api/topics/${topic}`).expect(200)).body.topic.is_pinned, true);
  await patch(mod, `/mod/topics/${topic}/status`, { status: 'hidden' }).expect(200);
  await request(app).get(`/api/topics/${topic}`).expect(404);
  await user.get(`/api/topics/${topic}`).expect(404);
  const queue = await mod.get('/api/mod/content?type=topics').expect(200);
  assert.ok(queue.body.items.some((t: { topic_id: number }) => t.topic_id === topic));
  const visible = await mod.get(`/api/topics/${topic}`).expect(200);
  assert.equal(visible.body.topic.title, 'Тема для проверки');
  await mod.get(`/api/topics/${topic}/locate/${message}`).expect(200);
  await patch(mod, `/mod/topics/${topic}/category`, { category_id: secondCategory }).expect(200);
  await patch(mod, `/mod/topics/${topic}/status`, { status: 'open' }).expect(200);
  const restored = await request(app).get(`/api/topics/${topic}`).expect(200);
  assert.equal(restored.body.topic.category_ref.category_id, secondCategory);
  assert.equal(restored.body.topic.is_pinned, true);
  await patch(mod, `/mod/topics/${topic}/pin`, { pinned: false }).expect(200);
});
test('Moderator can delete and restore material, invalid IDs/status are rejected', async () => {
  await patch(mod, `/mod/messages/${message}/status`, { status: 'deleted' }).expect(200);
  assert.ok((await mod.get('/api/mod/content?type=messages&status=deleted').expect(200)).body.total > 0);
  await patch(mod, `/mod/messages/${message}/status`, { status: 'visible' }).expect(200);
  await patch(mod, `/mod/topics/${topic}/status`, { status: 'deleted' }).expect(200);
  await request(app).get(`/api/topics/${topic}`).expect(404);
  await patch(mod, `/mod/topics/${topic}/status`, { status: 'open' }).expect(200);
  await patch(mod, `/mod/topics/${topic}/status`, { status: 'invalid' }).expect(400);
  await patch(mod, '/mod/messages/999999/status', { status: 'hidden' }).expect(404);
});
test('Complaint decisions retain reviewer and audit event; journal and queue are paginated', async () => {
  complaint = (await post(user, '/complaints', { target_type: 'message', target_id: message, reason: 'Проверка' }).expect(201)).body.complaint_id;
  await patch(mod, `/mod/complaints/${complaint}`, { status: 'reviewed' }).expect(200);
  await patch(mod, `/mod/complaints/${complaint}`, { status: 'resolved' }).expect(200);
  const saved = await db.complaint.findUniqueOrThrow({ where: { complaint_id: complaint } });
  assert.equal(saved.reviewed_by_user_id, modId);
  assert.ok(await db.moderationEvent.count({ where: { action: 'complaint_resolved' } }));
  const page = await mod.get('/api/mod/events?page=2').expect(200);
  assert.equal(page.body.page, 2);
  assert.equal(page.body.pageSize, 20);
});
test('Dictionary matches whole Unicode words and covers title, post and all editing paths', async () => {
  const w = await post(admin, '/admin/banned-words', { word: 'Запрет' }).expect(201);
  assert.equal(await checkBannedWords('запретный'), null);
  assert.equal(await checkBannedWords('Это ЗАПРЕТ!'), 'запрет');
  assert.equal(await checkBannedWords('беззапрет'), null);
  await post(user, '/topics', { title: 'ЗАПРЕТ', body: 'Нормально', category_id: category, edition: 'Java' }).expect(400);
  await patch(user, `/topics/${topic}`, { title: 'Теперь запрет!' }).expect(400);
  await post(user, `/topics/${topic}/messages`, { body: 'Это запрет.' }).expect(400);
  await patch(victim, `/messages/${message}`, { body: 'Это запрет!' }).expect(400);
  const events = await db.moderationEvent.findMany({ where: { action: 'reject_banned_word' } });
  assert.equal(events.length, 4);
  assert.ok(events.every((x) => x.executor_type === 'system' && x.word_id === w.body.word_id));
  await del(admin, `/admin/banned-words/${w.body.word_id}`).expect(204);
  await patch(user, `/topics/${topic}`, { title: 'После удаления запрет разрешён' }).expect(200);
});
test('Category/tag administration supports ordering and safe deletion', async () => {
  const c = await post(admin, '/admin/categories', { name: 'Новый раздел', description: 'Описание', sort_order: 0 }).expect(201);
  const categoryId = c.body.category_id;
  await patch(admin, `/admin/categories/${categoryId}`, { name: 'Первый раздел', sort_order: 0 }).expect(200);
  const catalog = await request(app).get('/api/catalog').expect(200);
  assert.equal(catalog.body.categories.find((c: { category_id: number }) => c.category_id === categoryId).name, 'Первый раздел');
  await del(admin, `/admin/categories/${secondCategory}`).expect(409);
  await del(admin, `/admin/categories/${categoryId}`).expect(204);
  const t = await post(admin, '/admin/tags', { name: 'Новый', color: '#123abc' }).expect(201);
  await patch(admin, `/admin/tags/${t.body.tag_id}`, { name: 'Обновлённый', color: '#abcdef' }).expect(200);
  await patch(admin, `/admin/tags/${t.body.tag_id}`, { color: 'red' }).expect(400);
  await del(admin, `/admin/tags/${t.body.tag_id}`).expect(204);
});
test('Forum settings are enforced by server, including registration and attachment policies', async () => {
  await patch(admin, '/admin/settings', { registration_enabled: false, allowed_file_types: ['image/png'], max_file_size_mb: 1, max_attachments_per_message: 1 }).expect(200);
  assert.equal((await request(app).get('/api/public-settings').expect(200)).body.registration_enabled, false);
  await post(request.agent(app), '/auth/register', { username: 'Blocked', email: 'blocked@example.test', password }).expect(403);
  await user.post('/api/uploads').set('Origin', origin).attach('file', Buffer.from('not allowed'), 'test.txt').expect(400);
  await patch(admin, '/admin/settings', { allowed_file_types: ['text/html'] }).expect(400);
  await patch(admin, '/admin/settings', { max_file_size_mb: 100 }).expect(400);
  await patch(admin, '/admin/settings', { registration_enabled: true, allowed_file_types: ['text/plain', 'image/png'], max_file_size_mb: 10, max_attachments_per_message: 5 }).expect(200);
});
test('Roles change immediately and cannot remove the last active administrator', async () => {
  await patch(admin, `/admin/users/${adminId}/role`, { role: 'user' }).expect(409);
  await patch(admin, `/admin/users/${userId}/role`, { role: 'moderator' }).expect(200);
  await user.get('/api/mod/complaints').expect(200);
  await patch(admin, `/admin/users/${userId}/role`, { role: 'user' }).expect(200);
  await user.get('/api/mod/complaints').expect(403);
});
test('Timed bans revoke sessions, expose reason on login and expire automatically', async () => {
  await post(mod, `/mod/users/${victimId}/ban`, { reason: 'Нарушение правил', duration_days: 7 }).expect(200);
  await post(victim, `/topics/${topic}/messages`, { body: 'Заблокированный ответ' }).expect(403);
  const denied = await post(request.agent(app), '/auth/login', { login: 'Visitor', password }).expect(403);
  assert.match(denied.body.error, /Нарушение правил/);
  await post(mod, `/mod/users/${victimId}/ban`, { reason: 'Повтор', duration_days: 7 }).expect(409);
  await db.ban.updateMany({ where: { banned_user_id: victimId, unban_date: null }, data: { ends_at: new Date(Date.now() - 1000) } });
  await post(victim, '/auth/login', { login: 'Visitor', password }).expect(200);
  await post(victim, `/topics/${topic}/messages`, { body: 'После окончания блокировки' }).expect(201);
  await post(mod, `/mod/users/${adminId}/ban`, { reason: 'Нельзя', duration_days: 1 }).expect(403);
  await post(mod, `/mod/users/${modId}/ban`, { reason: 'Нельзя', duration_days: 1 }).expect(400);
});
test('Permanent bans can be lifted manually', async () => {
  await post(mod, `/mod/users/${victimId}/ban`, { reason: 'Бессрочная блокировка', duration_days: null }).expect(200);
  await post(mod, `/mod/users/${victimId}/unban`, {}).expect(200);
  assert.equal((await db.user.findUniqueOrThrow({ where: { user_id: victimId } })).account_status, 'active');
});
test('Account deletion revokes sessions, restoration permits a fresh login', async () => {
  await post(victim, '/auth/login', { login: 'Visitor', password }).expect(200);
  await patch(admin, `/admin/users/${victimId}/status`, { status: 'deleted' }).expect(200);
  await victim.get('/api/me').expect(401);
  await post(victim, '/auth/login', { login: 'Visitor', password }).expect(401);
  await patch(admin, `/admin/users/${victimId}/role`, { role: 'admin' }).expect(409);
  await post(mod, `/mod/users/${victimId}/unban`, {}).expect(409);
  await patch(admin, `/admin/users/${victimId}/status`, { status: 'active' }).expect(200);
  await post(victim, '/auth/login', { login: 'Visitor', password }).expect(200);
  await patch(admin, `/admin/users/${adminId}/status`, { status: 'deleted' }).expect(409);
});
test('Daily unique activity is durable, deduplicated and UTC-ordered', async () => {
  await recordActivity(userId); await recordActivity(userId);
  const today = new Date().toISOString().slice(0, 10);
  assert.equal(await db.dailyActivity.count({ where: { user_id: userId, day: new Date(today) } }), 1);
  const old = new Date(Date.UTC(2026, 0, 1));
  await db.dailyActivity.upsert({ where: { user_id_day: { user_id: userId, day: old } }, create: { user_id: userId, day: old }, update: {} });
  await recordActivity(userId);
  assert.ok(await db.dailyActivity.findUnique({ where: { user_id_day: { user_id: userId, day: old } } }));
  const rows = (await admin.get('/api/admin/online').expect(200)).body;
  assert.equal(rows.length, Number(today.slice(-2)));
  assert.equal(rows[0].day, today.slice(0, 7) + '-01');
  assert.equal(rows.at(-1).day, today);
  assert.ok(rows.every((x: { day: string; count: number | null }) => x.count === null || (Number.isInteger(x.count) && x.count >= 0)));
  assert.ok(rows.at(-1).count >= 4);
});
test('Admin statistics expose totals without credentials', async () => {
  const stats = (await admin.get('/api/admin/stats').expect(200)).body;
  assert.ok(stats.users >= 4); assert.ok(stats.topics >= 1); assert.ok(stats.messages >= 2);
  const list = (await admin.get('/api/admin/users?q=Admin').expect(200)).body;
  assert.ok(list.total >= 1); assert.ok(!JSON.stringify(list).includes('password_hash'));
});
let supportTicket: number, supportFile: string;
test('Support requests require consent, isolate personal data and claim private attachments', async () => {
  await request(app).get('/api/support').expect(401);
  const input = { kind: 'technical', contact_email: 'contact@example.test', subject: 'Проблема с загрузкой', body: 'Не получается загрузить изображение', consent: false };
  await post(user, '/support', input).expect(400);
  const up = await user.post('/api/uploads').set('Origin', origin).attach('file', Buffer.from('diagnostics'), 'diagnostics.txt').expect(201);
  supportFile = up.body.url;
  const ticket = await post(user, '/support', { ...input, consent: true, upload_ids: [up.body.upload_id] }).expect(201);
  supportTicket = ticket.body.ticket_id;
  const mine = await user.get('/api/support').expect(200);
  assert.equal(mine.body.items[0].ticket_id, supportTicket);
  assert.equal(mine.body.items[0].attachments.length, 1);
  assert.equal((await victim.get('/api/support').expect(200)).body.total, 0);
  await request(app).get(supportFile).expect(404);
  await victim.get(supportFile).expect(404);
  await user.get(supportFile).expect(200);
  await mod.get(supportFile).expect(200);
  await post(user, '/support', { ...input, consent: true, upload_ids: [up.body.upload_id] }).expect(400);
  assert.equal(await db.supportTicket.count(), 1);
});
test('Staff can process support requests, users cannot impersonate staff or see the queue', async () => {
  await user.get('/api/mod/support').expect(403);
  await patch(user, `/mod/support/${supportTicket}`, { status: 'closed', answer: 'Ложный ответ' }).expect(403);
  const queue = await mod.get('/api/mod/support?status=open').expect(200);
  assert.equal(queue.body.items[0].contact_email, 'contact@example.test');
  await patch(mod, `/mod/support/${supportTicket}`, { status: 'in_progress', answer: 'Проверяем причину' }).expect(200);
  await patch(mod, `/mod/support/${supportTicket}`, { status: 'closed', answer: 'Исправлено. Повторите загрузку.' }).expect(200);
  const mine = await user.get('/api/support').expect(200);
  assert.equal(mine.body.items[0].status, 'closed');
  assert.equal(mine.body.items[0].answer, 'Исправлено. Повторите загрузку.');
  assert.equal((await mod.get('/api/mod/support?status=open').expect(200)).body.total, 0);
  await patch(mod, `/mod/support/${supportTicket}`, { status: 'closed', answer: '' }).expect(400);
  await patch(mod, '/mod/support/999999', { status: 'closed', answer: 'Нет обращения' }).expect(404);
});
test('Cleanup does not remove old support attachments', async () => {
  await db.upload.updateMany({ where: { upload_id: supportFile.split('/').at(-1) }, data: { created_at: new Date(Date.now() - 2 * 86400000) } });
  const { promisify } = await import('node:util');
  const { execFile } = await import('node:child_process');
  await promisify(execFile)(process.execPath, ['dist/src/maintenance.js'], { cwd: process.cwd(), env: process.env });
  await user.get(supportFile).expect(200);
});
