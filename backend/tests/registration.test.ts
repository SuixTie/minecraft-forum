import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { mockEmailProvider, deliveries } from './mail-fixture.js';
const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Use a separate _test database');
process.env.DATABASE_URL = url;
process.env.JWT_SECRET = 'registration-tests-only-secret-at-least-32-characters';
process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
const transport = mockEmailProvider();
const { app } = await import('../src/app.js');
const { db } = await import('../src/core.js');
const origin = 'http://localhost:5173', password = 'Registration-test-password-123';
const post = (p: string, body: unknown, agent = request.agent(app)) => agent.post('/api' + p).set('Origin', origin).send(body);
let sequence = 0;
async function start() {
  const n = ++sequence, email = `registration${n}@example.test`, username = `Registration${n}`;
  const r = await post('/auth/register', { username, email, password }).expect(202);
  return { ...r.body, email, username, code: deliveries.at(-1)!.code } as { challenge_id: string; email: string; username: string; code: string };
}
const wrong = (code: string) => code === '000000' ? '111111' : '000000';
async function cooldown(email: string) {
  await db.registrationChallenge.update({ where: { email }, data: { sent_at: new Date(Date.now() - 61000) } });
}
before(async () => {
  await db.$executeRawUnsafe('TRUNCATE forum_schema.registration_challenge, forum_schema.registration_mail_quota, forum_schema.users, forum_schema.role, forum_schema.forum_settings RESTART IDENTITY CASCADE');
});
after(async () => { await db.$disconnect(); transport.mock.restore(); });

test('Registration starts a challenge, sends six digits, stores only password/code digests and creates no account/session', async () => {
  const r = await post('/auth/register', { username: 'FirstRegistrant', email: ' FIRST@example.test ', password }).expect(202);
  assert.equal(r.headers['set-cookie'], undefined);
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(r.body.code, undefined);
  assert.equal(await db.user.count(), 0);
  assert.equal(await db.userSession.count(), 0);
  const row = await db.registrationChallenge.findUniqueOrThrow({ where: { email: 'first@example.test' } });
  assert.ok(row.password_hash.startsWith('$2'));
  assert.match(row.code_digest, /^[a-f0-9]{64}$/);
  assert.notEqual(row.code_digest, deliveries.at(-1)!.code);
  assert.match(deliveries.at(-1)!.code, /^\d{6}$/);
  await post('/auth/login', { login: 'first@example.test', password }).expect(401);
  await post('/topics', {}).expect(401);
});
test('Correct code creates a verified user and HttpOnly session exactly once', async () => {
  const c = await start(), agent = request.agent(app);
  const r = await post('/auth/register/verify', c, agent).expect(201);
  assert.ok(String(r.headers['set-cookie']).includes('HttpOnly'));
  assert.ok(!('password_hash' in r.body));
  const user = await db.user.findUniqueOrThrow({ where: { email: c.email } });
  assert.ok(user.email_verified_at);
  assert.equal(user.username, c.username);
  await agent.get('/api/me').expect(200);
  await post('/auth/register/verify', c).expect(400);
  assert.equal(await db.userSession.count({ where: { user_id: user.user_id } }), 1);
  const consumed = await db.registrationChallenge.findUniqueOrThrow({ where: { email: c.email } });
  assert.equal(consumed.password_hash, ''); assert.equal(consumed.code_digest, '');
});
test('Wrong attempts persist and the correct code is rejected after five failures', async () => {
  const c = await start();
  for (let i = 0; i < 5; i++) await post('/auth/register/verify', { ...c, code: wrong(c.code) }).expect(400);
  assert.equal((await db.registrationChallenge.findUniqueOrThrow({ where: { email: c.email } })).attempts, 5);
  await post('/auth/register/verify', c).expect(400);
  assert.equal(await db.user.count({ where: { email: c.email } }), 0);
});
test('Expired and unknown challenges and malformed codes cannot register', async () => {
  const c = await start();
  await db.registrationChallenge.update({ where: { email: c.email }, data: { expires_at: new Date(Date.now() - 1) } });
  await post('/auth/register/verify', c).expect(400);
  await post('/auth/register/verify', { ...c, challenge_id: '00000000-0000-4000-8000-000000000001' }).expect(400);
  for (const code of ['12345', '1234567', 'abcdef', 123456]) await post('/auth/register/verify', { ...c, code }).expect(400);
});
test('Resend enforces cooldown, rotates challenge and invalidates old codes', async () => {
  const c = await start();
  await post('/auth/register/resend', c).expect(429);
  await cooldown(c.email);
  const next = await post('/auth/register/resend', c).expect(202);
  assert.notEqual(next.body.challenge_id, c.challenge_id);
  await post('/auth/register/verify', c).expect(400);
  await post('/auth/register/verify', { challenge_id: next.body.challenge_id, code: deliveries.at(-1)!.code }).expect(201);
  await post('/auth/register/resend', next.body).expect(400);
});
test('Per-address hourly send cap survives resend and new registration requests', async () => {
  const c = await start();
  await cooldown(c.email);
  await db.registrationChallenge.update({ where: { email: c.email }, data: { send_count: 5 } });
  await post('/auth/register/resend', c).expect(429);
  await post('/auth/register', { username: c.username, email: c.email, password }).expect(429);
});
test('Send allowance resets after an hour', async () => {
  const c = await start();
  await db.registrationChallenge.update({ where: { email: c.email }, data: { sent_at: new Date(Date.now() - 61000), send_count: 5, window_started_at: new Date(Date.now() - 3601000) } });
  await post('/auth/register/resend', c).expect(202);
  assert.equal((await db.registrationChallenge.findUniqueOrThrow({ where: { email: c.email } })).send_count, 1);
});
test('Provider rejection returns 503 and rolls back challenge and quota', async () => {
  const sendCount = deliveries.length;
  const before = await db.registrationMailQuota.findMany();
  transport.mock.mockImplementationOnce(async () => new Response('{"message":"private provider error"}', { status: 401 }));
  const r = await post('/auth/register', { username: 'FailedDelivery', email: 'failed@example.test', password }).expect(503);
  assert.ok(!JSON.stringify(r.body).includes('private provider error'));
  assert.equal(await db.registrationChallenge.count({ where: { email: 'failed@example.test' } }), 0);
  assert.deepEqual(await db.registrationMailQuota.findMany(), before);
  assert.equal(deliveries.length, sendCount);
});
test('Transport timeout does not create an account or expose diagnostics', async () => {
  transport.mock.mockImplementationOnce(async () => { throw new Error('private timeout data'); });
  const r = await post('/auth/register', { username: 'TimeoutDelivery', email: 'timeout@example.test', password }).expect(503);
  assert.ok(!JSON.stringify(r.body).includes('private timeout'));
  assert.equal(await db.registrationChallenge.count({ where: { email: 'timeout@example.test' } }), 0);
});
test('Failed resend leaves previous challenge valid', async () => {
  const c = await start(); await cooldown(c.email);
  transport.mock.mockImplementationOnce(async () => new Response('{}', { status: 503 }));
  await post('/auth/register/resend', c).expect(503);
  await post('/auth/register/verify', c).expect(201);
});
test('Missing mail credentials fail closed without a bypass or session', async () => {
  const key = process.env.BREVO_API_KEY; delete process.env.BREVO_API_KEY;
  try {
    const r = await post('/auth/register', { username: 'NoConfiguration', email: 'no-config@example.test', password }).expect(503);
    assert.equal(r.headers['set-cookie'], undefined);
    assert.equal(await db.registrationChallenge.count({ where: { email: 'no-config@example.test' } }), 0);
  } finally { process.env.BREVO_API_KEY = key; }
});
test('Shared UTC daily budget is enforced before sending a letter', async () => {
  const day = new Date(); day.setUTCHours(0, 0, 0, 0);
  await db.registrationMailQuota.upsert({ where: { day }, create: { day, sent_count: 280 }, update: { sent_count: 280 } });
  const sent = deliveries.length;
  await post('/auth/register', { username: 'DailyLimit', email: 'daily@example.test', password }).expect(429);
  assert.equal(deliveries.length, sent);
  await db.registrationMailQuota.update({ where: { day }, data: { sent_count: 0 } });
});
test('Two simultaneous verifications create only one account and one session', async () => {
  const c = await start();
  const responses = await Promise.all([post('/auth/register/verify', c), post('/auth/register/verify', c)]);
  assert.deepEqual(responses.map(r => r.status).sort(), [201, 400]);
  const u = await db.user.findUniqueOrThrow({ where: { email: c.email } });
  assert.equal(await db.userSession.count({ where: { user_id: u.user_id } }), 1);
});
test('Registration switch also disables code verification and resend', async () => {
  const c = await start();
  await db.forumSettings.update({ where: { setting_id: 1 }, data: { registration_enabled: false } });
  await post('/auth/register/verify', c).expect(403);
  await post('/auth/register/resend', c).expect(403);
  await post('/auth/register', { username: 'Disabled', email: 'disabled@example.test', password }).expect(403);
  await db.forumSettings.update({ where: { setting_id: 1 }, data: { registration_enabled: true } });
});
