import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
// Never run destructive tests against an arbitrary database.
const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test'))
  throw new Error('TEST_DATABASE_URL must point to a separate database ending in _test');
process.env.DATABASE_URL = url;
process.env.JWT_SECRET = 'integration-test-only-secret-at-least-32-characters';
process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
process.env.UPLOAD_DIR = process.env.TEST_UPLOAD_DIR ?? '/tmp/minecraft-forum-test-uploads';
const { app } = await import('../src/app.js');
const { db } = await import('../src/core.js');
const a = request.agent(app),
  b = request.agent(app);
const origin = 'http://localhost:5173';
let alice: number,
  bob: number,
  category: number,
  tags: number[],
  topic: number,
  initial: number,
  reply: number,
  nested: number,
  upload: string,
  attachment: number;
const post = (agent: typeof a, path: string, body: unknown) =>
  agent
    .post('/api' + path)
    .set('Origin', origin)
    .send(body);
const patch = (agent: typeof a, path: string, body: unknown) =>
  agent
    .patch('/api' + path)
    .set('Origin', origin)
    .send(body);
const put = (agent: typeof a, path: string, body: unknown) =>
  agent
    .put('/api' + path)
    .set('Origin', origin)
    .send(body);
const del = (agent: typeof a, path: string) => agent.delete('/api' + path).set('Origin', origin);
before(async () => {
  await db.$executeRawUnsafe(
    'TRUNCATE forum_schema.role, forum_schema.users, forum_schema.category, forum_schema.tag RESTART IDENTITY CASCADE',
  );
  category = (await db.category.create({ data: { name: 'Выживание', description: 'Тест' } }))
    .category_id;
  tags = (await db.tag.createManyAndReturn({ data: [{ name: 'Вопрос' }, { name: 'Гайд' }] })).map(
    (t) => t.tag_id,
  );
});
after(async () => {
  await db.$disconnect();
});
test('Public liveness is not cacheable', async () => {
  const r = await request(app).get('/api/health').expect(200);
  assert.equal(r.body.status, 'ok');
  assert.equal(r.headers['cache-control'], 'no-store');
});
test('Public readiness checks the database and is not cacheable', async () => {
  const r = await request(app).get('/api/ready').expect(200);
  assert.equal(r.body.status, 'ok');
  assert.equal(r.headers['cache-control'], 'no-store');
});
test('Guests can read forum content but personal and staff endpoints require a session', async () => {
  await request(app).get('/api/topics').expect(200);
  await request(app).get('/api/catalog').expect(200);
  await request(app).get('/api/me').expect(401);
  await request(app).get('/api/topics?bookmarks=true').expect(401);
  await request(app).get('/api/mod/complaints').expect(401);
  await request(app).get('/api/admin/stats').expect(401);
});
test('Reject cross-origin mutations, invalid registration and too long bcrypt input', async () => {
  await request(app)
    .post('/api/auth/register')
    .set('Origin', 'https://evil.example')
    .send({})
    .expect(403);
  await post(a, '/auth/register', { username: 'a', email: 'bad', password: 'short' }).expect(400);
  await post(a, '/auth/register', {
    username: 'Aaa',
    email: 'a@b.com',
    password: 'я'.repeat(40),
  }).expect(400);
});
test('Register accounts, cookie is HttpOnly, stored password is bcrypt', async () => {
  const r = await post(a, '/auth/register', {
    username: 'Alice',
    email: 'Alice@example.com',
    password: 'Strong-pass-123',
  }).expect(201);
  alice = r.body.user_id;
  assert.ok(String(r.headers['set-cookie']).includes('HttpOnly'));
  assert.ok(String(r.headers['set-cookie']).includes('SameSite=Strict'));
  assert.ok(!('password_hash' in r.body));
  bob = (
    await post(b, '/auth/register', {
      username: 'Bob',
      email: 'bob@example.com',
      password: 'Strong-pass-123',
    }).expect(201)
  ).body.user_id;
  const user = await db.user.findUniqueOrThrow({ where: { user_id: alice } });
  assert.ok(user.password_hash.startsWith('$2'));
  assert.equal(user.email, 'alice@example.com');
  await post(a, '/auth/register', {
    username: 'Alice',
    email: 'duplicate@example.com',
    password: 'Strong-pass-123',
  }).expect(409);
});
test('Login validates credentials and accepts normalised email', async () => {
  const c = request.agent(app);
  await post(c, '/auth/login', { login: 'Alice', password: 'incorrect' }).expect(401);
  await post(c, '/auth/login', { login: 'ALICE@EXAMPLE.COM', password: 'Strong-pass-123' }).expect(
    200,
  );
  await c.get('/api/me').expect(200);
});
test('Catalog exposes two version lists and rejects invalid or wrong-edition versions before saving', async () => {
  const catalog = await request(app).get('/api/catalog').expect(200);
  assert.ok(catalog.body.gameVersions.Java.some((v: { id: string }) => v.id === '1.21.4'));
  assert.ok(catalog.body.gameVersions.Bedrock.some((v: { id: string }) => v.id === '1.21.40'));
  const count = await db.topic.count();
  for (const [edition, game_version] of [['Java', '1.21.40'], ['Bedrock', '1.21.4'], ['Java', '99.99.99'], ['Bedrock', '1.21.999']]) {
    const result = await post(a, '/topics', { title: 'Проверка версии', body: 'Текст проверки', category_id: category, edition, game_version }).expect(400);
    assert.match(result.body.error, /Неизвестная версия/);
  }
  assert.equal(await db.topic.count(), count);
  await request(app).get('/api/topics?edition=Java&version=1.21.40').expect(400);
  await request(app).get('/api/topics?edition=Bedrock&version=1.21.40').expect(200);
  await request(app).get('/api/topics?version=1.21.40').expect(200);
  const valid = await post(a, '/topics', { title: 'Проверка Bedrock', body: 'Версия из правильного списка', category_id: category, edition: 'Bedrock', game_version: '1.21.40' }).expect(201);
  const saved = await db.topic.findUniqueOrThrow({ where: { topic_id: valid.body.topic_id } });
  assert.equal(saved.edition, 'Bedrock');
  assert.equal(saved.game_version, '1.21.40');
  await db.message.deleteMany({ where: { topic_id: saved.topic_id } });
  await db.topic.delete({ where: { topic_id: saved.topic_id } });
});
test('Create topic atomically with initial message and multiple tags', async () => {
  const r = await post(a, '/topics', {
    title: 'Как построить ферму?',
    body: 'Нужна помощь с **фермой**',
    category_id: category,
    tag_ids: tags,
    edition: 'Java',
    game_version: '1.21.1',
  }).expect(201);
  topic = r.body.topic_id;
  const t = await a.get('/api/topics/' + topic).expect(200);
  assert.equal(t.body.topic.topic_tag_topic_id_links.length, 2);
  initial = t.body.messages[0].message_id;
  assert.equal(t.body.initial_message_id, initial);
  const count = await db.topic.count();
  await post(a, '/topics', {
    title: 'Ошибка',
    body: 'Текст',
    category_id: category,
    tag_ids: [999],
    edition: 'Java',
  }).expect(400);
  assert.equal(await db.topic.count(), count);
});
test('Subscriptions and bookmarks are explicit idempotent state changes', async () => {
  await put(a, `/topics/${topic}/subscription`, { active: true }).expect(200);
  await put(a, `/topics/${topic}/subscription`, { active: true }).expect(200);
  await put(a, `/topics/${topic}/bookmark`, { active: true }).expect(200);
  const r = await a.get('/api/topics?bookmarks=true').expect(200);
  assert.equal(r.body.total, 1);
});
test('Create tree replies, validate empty input and generate notifications', async () => {
  await post(b, `/topics/${topic}/messages`, { body: '   ' }).expect(400);
  reply = (
    await post(b, `/topics/${topic}/messages`, {
      body: 'Вот схема фермы',
      parent_message_id: initial,
    }).expect(201)
  ).body.message_id;
  nested = (
    await post(a, `/topics/${topic}/messages`, {
      body: 'Спасибо за схему!',
      parent_message_id: reply,
    }).expect(201)
  ).body.message_id;
  const r = await a.get('/api/topics/' + topic).expect(200);
  assert.equal(
    r.body.messages.find((x: { message_id: number }) => x.message_id === nested).parent_message_id,
    reply,
  );
  const n = await a.get('/api/notifications').expect(200);
  assert.equal(n.body.unread, 1);
  assert.equal(n.body.items[0].type, 'reply');
  const n2 = await b.get('/api/notifications').expect(200);
  assert.equal(n2.body.unread, 1);
  await b
    .patch('/api/notifications/' + n.body.items[0].notification_id + '/read')
    .set('Origin', origin)
    .expect(404);
  await patch(a, '/notifications/' + n.body.items[0].notification_id + '/read', {}).expect(204);
});
test('Reject reply references across topics', async () => {
  const other = await post(a, '/topics', {
    title: 'Другая тема',
    body: 'Текст',
    category_id: category,
    edition: 'Bedrock',
  }).expect(201);
  await post(b, `/topics/${other.body.topic_id}/messages`, {
    body: 'Ответ',
    parent_message_id: initial,
  }).expect(400);
});
test('Ownership checks protect messages, topics and initial message deletion', async () => {
  await patch(b, `/messages/${initial}`, { body: 'Чужая правка' }).expect(403);
  await del(b, `/topics/${topic}`).expect(403);
  await del(a, `/messages/${initial}`).expect(409);
  await patch(b, `/messages/${reply}`, { body: 'Обновлённая схема' }).expect(200);
  await patch(a, `/topics/${topic}`, { title: 'Как построить ферму в Minecraft?' }).expect(200);
});
test('Reactions toggle and cannot duplicate', async () => {
  await post(a, `/messages/${reply}/reactions`, { emoji: '🔥' }).expect(200, { active: true });
  await post(a, `/messages/${reply}/reactions`, { emoji: '🔥' }).expect(200, { active: false });
  await post(a, `/messages/${reply}/reactions`, { emoji: '<script>' }).expect(400);
});
test('Full emoji catalog is public; compound reactions survive database round trips and toggle off', async () => {
  const catalog = await request(app).get('/api/emoji-catalog').expect(200);
  assert.equal(catalog.body.entries.length, 3963);
  assert.match(catalog.headers['cache-control'], /max-age/);
  for (const emoji of ['🇷🇺', '1️⃣', '👩🏿‍🚀', '🏳️‍🌈', '👩🏻‍❤️‍💋‍👨🏽']) {
    await post(a, `/messages/${reply}/reactions`, { emoji }).expect(200, { active: true });
    const row = await db.reaction.findFirstOrThrow({ where: { message_id: reply, emoji } });
    assert.equal(row.emoji, emoji);
    await post(a, `/messages/${reply}/reactions`, { emoji }).expect(200, { active: false });
  }
  await post(a, `/messages/${reply}/reactions`, { emoji: '😀😀' }).expect(400);
});
test('Files validate content, are owned, and can only be claimed once', async () => {
  await a
    .post('/api/uploads')
    .set('Origin', origin)
    .attach('file', Buffer.from('<script>alert(1)</script>'), 'bad.png')
    .expect(400);
  const up = await a
    .post('/api/uploads')
    .set('Origin', origin)
    .attach('file', Buffer.from('Схема фермы\n'), 'farm.txt')
    .expect(201);
  upload = up.body.upload_id;
  await request(app).get(up.body.url).expect(404);
  await b.get(up.body.url).expect(404);
  await post(b, `/topics/${topic}/messages`, {
    body: 'Кража вложения',
    upload_ids: [upload],
  }).expect(400);
  const m = await post(a, `/topics/${topic}/messages`, {
    body: 'Мой файл',
    upload_ids: [upload],
  }).expect(201);
  await post(a, `/topics/${topic}/messages`, { body: 'Повтор', upload_ids: [upload] }).expect(400);
  const t = await a.get('/api/topics/' + topic).expect(200);
  attachment = t.body.messages.find(
    (x: { message_id: number }) => x.message_id === m.body.message_id,
  ).attachment_message_id_links[0].attachment_id;
  const file = await b.get(up.body.url).expect(200);
  assert.ok(String(file.headers['content-disposition']).startsWith('attachment'));
  await del(b, '/attachments/' + attachment).expect(403);
  await del(a, '/attachments/' + attachment).expect(204);
  await a.get(up.body.url).expect(404);
});
test('Profile supports own nick, bio and uploaded avatar only', async () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  const up = await a
    .post('/api/uploads')
    .set('Origin', origin)
    .attach('file', png, 'avatar.png')
    .expect(201);
  await patch(b, '/me', {
    username: 'Bob',
    bio: 'Test',
    avatar_upload_id: up.body.upload_id,
  }).expect(400);
  const p = await patch(a, '/me', {
    username: 'Alice',
    bio: 'Строю миры',
    avatar_upload_id: up.body.upload_id,
  }).expect(200);
  assert.ok(p.body.avatar_url.startsWith('/api/files/'));
  const pub = await b.get('/api/users/' + alice).expect(200);
  assert.ok(!('email' in pub.body));
  await b.get(pub.body.avatar_url).expect(200);
});
test('Uploads persist bytes in PostgreSQL with exact Unicode download names', async () => {
  const name = 'Проверка аудита 🌍.txt',
    text = 'Файл переживёт новый контейнер\n';
  const up = await a
    .post('/api/uploads')
    .set('Origin', origin)
    .attach('file', Buffer.from(text), name)
    .expect(201);
  assert.equal(up.body.file_name, name);
  const content = await db.uploadContent.findUniqueOrThrow({
    where: { upload_id: up.body.upload_id },
  });
  assert.equal(Buffer.from(content.data).toString(), text);
  assert.equal(content.byte_size, Buffer.byteLength(text));
  // No disk file is written. A fresh connection still serves authoritative bytes.
  const { access } = await import('node:fs/promises');
  await assert.rejects(access(`${process.env.UPLOAD_DIR}/${up.body.upload_id}`));
  const file = await a.get(up.body.url).expect(200);
  assert.equal(file.text, text);
  assert.ok(String(file.headers['content-disposition']).includes(encodeURIComponent(name)));
  await b.get(up.body.url).expect(404);
  await db.upload.delete({ where: { upload_id: up.body.upload_id } });
  assert.equal(await db.uploadContent.count({ where: { upload_id: up.body.upload_id } }), 0);
});
test('Missing legacy files return a clear 410, not 500, after access checks', async () => {
  const legacy = await db.upload.create({
    data: {
      owner_id: alice,
      file_name: 'legacy.txt',
      file_type: 'text/plain',
      storage_path: 'missing-test-file',
    },
  });
  await b.get(`/api/files/${legacy.upload_id}`).expect(404);
  const response = await a.get(`/api/files/${legacy.upload_id}`).expect(410);
  assert.match(response.body.error, /загрузить.*повторно/);
  assert.ok(!response.headers['content-disposition']);
  await db.upload.delete({ where: { upload_id: legacy.upload_id } });
});
test('Surviving legacy bytes are migrated on access and remain readable without disk', async () => {
  const { writeFile, unlink } = await import('node:fs/promises');
  const legacy = await db.upload.create({
    data: {
      owner_id: alice,
      file_name: 'legacy-survives.txt',
      file_type: 'text/plain',
      storage_path: 'legacy-survives',
    },
  });
  const location = `${process.env.UPLOAD_DIR}/legacy-survives`;
  await writeFile(location, 'surviving bytes');
  await a.get(`/api/files/${legacy.upload_id}`).expect(200);
  await unlink(location);
  const response = await a.get(`/api/files/${legacy.upload_id}`).expect(200);
  assert.equal(response.text, 'surviving bytes');
  await db.upload.delete({ where: { upload_id: legacy.upload_id } });
});
test('Storage budget rejects new bytes atomically without orphan metadata', async () => {
  process.env.MAX_UPLOAD_STORAGE_MB = '0.000001';
  try {
    const before = await db.upload.count();
    await a
      .post('/api/uploads')
      .set('Origin', origin)
      .attach('file', Buffer.from('over budget'), 'budget.txt')
      .expect(413);
    assert.equal(await db.upload.count(), before);
  } finally {
    delete process.env.MAX_UPLOAD_STORAGE_MB;
  }
});
test('Search covers topics, messages, users and all filters', async () => {
  const t = await a
    .get(
      `/api/search?q=ферму&type=topics&category=${category}&tag=${tags[0]}&edition=Java&version=1.21.1`,
    )
    .expect(200);
  assert.equal(t.body.total, 1);
  const m = await a.get('/api/search?q=схема&type=messages').expect(200);
  assert.ok(m.body.total >= 1);
  const u = await a.get('/api/search?q=Alice&type=users').expect(200);
  assert.equal(u.body.total, 1);
  const no = await a.get('/api/search?q=ферму&type=topics&edition=Bedrock').expect(200);
  assert.equal(no.body.total, 0);
  await a.get('/api/topics?page=-1').expect(400);
});
test('Author filter returns only public topics by the selected player', async () => {
  const own = await a.get('/api/topics?author=' + alice).expect(200);
  assert.ok(own.body.items.length > 0);
  assert.ok(own.body.items.every((t: { author_id: number }) => t.author_id === alice));
  const other = await a.get('/api/topics?author=' + bob).expect(200);
  assert.equal(other.body.total, 0);
  await a.get('/api/topics?author=invalid').expect(400);
});
test('Complaints support exactly one topic, message or user, no moderation endpoint', async () => {
  await post(b, '/complaints', { target_type: 'topic', target_id: topic, reason: 'Спам' }).expect(
    201,
  );
  await post(a, '/complaints', { target_type: 'message', target_id: reply, reason: 'Спам' }).expect(
    201,
  );
  await post(a, '/complaints', { target_type: 'user', target_id: bob, reason: 'Спам' }).expect(201);
  await post(a, '/complaints', { target_type: 'topic', target_id: topic, reason: 'Спам' }).expect(
    400,
  );
  await post(b, '/complaints', { target_type: 'message', target_id: reply, reason: 'Спам' }).expect(
    400,
  );
  await post(a, '/complaints', { target_type: 'user', target_id: alice, reason: 'Спам' }).expect(
    400,
  );
  await post(a, '/complaints', { target_type: 'topic', target_id: 999999, reason: 'Спам' }).expect(
    404,
  );
  await a.get('/api/admin').expect(404);
});
test('Deleted own message is a tombstone, descendants remain, hidden text is not searchable', async () => {
  await del(b, `/messages/${reply}`).expect(204);
  const r = await a.get('/api/topics/' + topic).expect(200);
  const deleted = r.body.messages.find((x: { message_id: number }) => x.message_id === reply);
  assert.equal(deleted.body, 'Сообщение удалено');
  assert.equal(deleted.author_ref, null);
  assert.ok(r.body.messages.some((x: { message_id: number }) => x.message_id === nested));
  const s = await a.get('/api/search?q=Обновлённая&type=messages').expect(200);
  assert.equal(s.body.total, 0);
});
test('Root pagination keeps whole reply branches and notification location resolves a page', async () => {
  await db.message.createMany({
    data: Array.from({ length: 12 }, (_, i) => ({
      topic_id: topic,
      author_id: alice,
      body: 'Корневое ' + i,
    })),
  });
  const r = await a.get(`/api/topics/${topic}?page=1`).expect(200);
  assert.equal(r.body.total, 14);
  assert.ok(r.body.messages.length > 10);
  const last = await db.message.findFirstOrThrow({
    where: { topic_id: topic },
    orderBy: { message_id: 'desc' },
  });
  const loc = await a.get(`/api/topics/${topic}/locate/${last.message_id}`).expect(200);
  assert.equal(loc.body.page, 2);
  const page2 = await a.get(`/api/topics/${topic}?page=2`).expect(200);
  assert.ok(
    page2.body.messages.some((m: { message_id: number }) => m.message_id === last.message_id),
  );
});
test('Closed topics reject replies, hidden and soft-deleted topics are inaccessible', async () => {
  await db.topic.update({ where: { topic_id: topic }, data: { status: 'closed' } });
  await post(a, `/topics/${topic}/messages`, { body: 'Закрыто' }).expect(409);
  await db.topic.update({ where: { topic_id: topic }, data: { status: 'hidden' } });
  await a.get('/api/topics/' + topic).expect(404);
  await db.topic.update({ where: { topic_id: topic }, data: { status: 'open' } });
  await del(a, `/topics/${topic}`).expect(204);
  await a.get('/api/topics/' + topic).expect(404);
  const saved = await a.get('/api/topics?bookmarks=true').expect(200);
  assert.equal(saved.body.total, 0);
});
test('Logout revokes the server session, replayed JWT cookie is rejected', async () => {
  const c = request.agent(app);
  const login = await post(c, '/auth/login', { login: 'Bob', password: 'Strong-pass-123' }).expect(
    200,
  );
  const cookie = String(login.headers['set-cookie'][0]).split(';')[0];
  await post(c, '/auth/logout', {}).expect(204);
  await request(app).get('/api/me').set('Cookie', cookie).expect(401);
});

test('Registration is immediate without mail credentials and email-code endpoints are absent', async () => {
  assert.equal(process.env.BREVO_API_KEY, undefined);
  const c = request.agent(app);
  const registered = await post(c, '/auth/register', {
    username: 'NoEmailVerification', email: 'no-email-verification@example.test', password: 'Strong-pass-123',
  }).expect(201);
  assert.ok(registered.body.user_id);
  assert.equal(registered.body.challenge_id, undefined);
  assert.ok(String(registered.headers['set-cookie']).includes('HttpOnly'));
  await c.get('/api/me').expect(200);
  await post(c, '/auth/register/verify', { code: '123456' }).expect(404);
  await post(c, '/auth/register/resend', {}).expect(404);
});
