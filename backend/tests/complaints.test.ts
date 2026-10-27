import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import bcrypt from "bcrypt";
const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_test")) throw new Error("Use a separate _test database");
process.env.DATABASE_URL = url;
process.env.JWT_SECRET = "complaint-tests-only-secret-at-least-32-characters";
process.env.FRONTEND_ORIGIN = "http://localhost:5173";
const { app } = await import("../src/app.js");
const { db } = await import("../src/core.js");
const mod = request.agent(app), other = request.agent(app), admin = request.agent(app), ordinary = request.agent(app);
type Agent = typeof mod;
const origin = "http://localhost:5173", password = "Complaint-test-password-123";
const patch = (a: Agent, n: number, data: object) =>
  a.patch(`/api/mod/complaints/${n}`).set("Origin", origin).send(data);
let modId: number, otherId: number, authorId: number, reporterId: number, topic: number, message: number;
before(async () => {
  await db.$executeRawUnsafe("TRUNCATE forum_schema.admin, forum_schema.role, forum_schema.users, forum_schema.category RESTART IDENTITY CASCADE");
  const hash = await bcrypt.hash(password, 10);
  const modRole = await db.role.create({ data: { name: "moderator" } });
  const userRole = await db.role.create({ data: { name: "user" } });
  const adminRole = await db.role.create({ data: { name: "admin" } });
  for (const [name, role, agent] of [
    ["ReviewMod", modRole, mod], ["OtherMod", modRole, other],
    ["Reporter", userRole, ordinary], ["Author", userRole, null],
  ] as const) {
    const u = await db.user.create({ data: {
      username: name, email: `${name}@example.test`, password_hash: hash, role_id: role.role_id,
    } });
    if (name === "ReviewMod") modId = u.user_id;
    if (name === "OtherMod") otherId = u.user_id;
    if (name === "Reporter") reporterId = u.user_id;
    if (name === "Author") authorId = u.user_id;
    if (agent) await agent.post("/api/auth/login").set("Origin", origin).send({ login: name, password }).expect(200);
  }
  await db.admin.create({ data: { login: "ReviewAdmin", password_hash: hash, role_id: adminRole.role_id } });
  await admin.post("/api/auth/login").set("Origin", origin).send({ login: "ReviewAdmin", password }).expect(200);
  const cat = await db.category.create({ data: { name: "Review category" } });
  topic = (await db.topic.create({ data: {
    author_id: reporterId, category_id: cat.category_id, title: "Reported topic", edition: "Java",
  } })).topic_id;
  message = (await db.message.create({ data: { author_id: authorId, topic_id: topic, body: "Hidden evidence", status: "hidden" } })).message_id;
});
after(async () => { await db.$disconnect(); });
async function complaint(target: "message" | "topic" | "user" = "message") {
  return (await db.complaint.create({ data: {
    reporter_id: reporterId, reason: "Нарушение правил", explanation: "Проверьте материал целиком",
    ...(target === "message" ? { target_message_id: message } :
      target === "topic" ? { target_topic_id: topic } : { target_user_id: authorId }),
  } })).complaint_id;
}
test("Complaint details and hidden evidence are staff-only; no credentials are returned", async () => {
  const n = await complaint();
  await request(app).get(`/api/mod/complaints/${n}`).expect(401);
  await ordinary.get(`/api/mod/complaints/${n}`).expect(403);
  await patch(ordinary, n, { status: "reviewed" }).expect(403);
  const response = await mod.get(`/api/mod/complaints/${n}`).expect(200);
  assert.equal(response.body.target_message_ref.body, "Hidden evidence");
  assert.equal(response.body.target_person.user_id, authorId);
  assert.ok(!JSON.stringify(response.body).includes("password_hash"));
  assert.ok(!JSON.stringify(response.body).includes("@example.test"));
  await mod.get("/api/mod/complaints/999999").expect(404);
});
test("A claim is idempotent and blocks another staff member without losing the case", async () => {
  const n = await complaint();
  await patch(mod, n, { status: "reviewed" }).expect(200);
  await patch(mod, n, { status: "reviewed" }).expect(200);
  await patch(other, n, { status: "reviewed" }).expect(409);
  await patch(admin, n, { status: "resolved", reason: "Нельзя перехватить" }).expect(409);
  const c = await db.complaint.findUniqueOrThrow({ where: { complaint_id: n } });
  assert.equal(c.status, "reviewed");
  assert.equal(c.reviewed_by_user_id, modId);
  assert.ok(c.review_started_at);
  assert.equal(await db.moderationEvent.count({ where: { action: "complaint_reviewed", reason: `Жалоба #${n}: взята на рассмотрение` } }), 1);
  const list = await mod.get("/api/mod/complaints?status=reviewed").expect(200);
  assert.ok(list.body.items.some((c: { complaint_id: number }) => c.complaint_id === n));
});
test("Two concurrent claims have exactly one winner", async () => {
  const n = await complaint();
  const results = await Promise.all([
    patch(mod, n, { status: "reviewed" }), patch(other, n, { status: "reviewed" }),
  ]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
});
test("Only the reviewer can release; released complaints can be taken by another moderator", async () => {
  const n = await complaint();
  await patch(mod, n, { status: "reviewed" }).expect(200);
  await patch(other, n, { status: "pending" }).expect(409);
  await patch(mod, n, { status: "pending" }).expect(200);
  const released = await db.complaint.findUniqueOrThrow({ where: { complaint_id: n } });
  assert.equal(released.reviewed_by_user_id, null);
  assert.equal(released.review_started_at, null);
  await patch(other, n, { status: "reviewed" }).expect(200);
});
test("An inactive reviewer's complaint can be reclaimed", async () => {
  const n = await complaint();
  await patch(other, n, { status: "reviewed" }).expect(200);
  const userRole = await db.role.findUniqueOrThrow({ where: { name: "user" } });
  const modRole = await db.role.findUniqueOrThrow({ where: { name: "moderator" } });
  await db.user.update({ where: { user_id: otherId }, data: { role_id: userRole.role_id } });
  try {
    await patch(mod, n, { status: "reviewed" }).expect(200);
    assert.equal((await db.complaint.findUniqueOrThrow({ where: { complaint_id: n } })).reviewed_by_user_id, modId);
  } finally {
    await db.user.update({ where: { user_id: otherId }, data: { role_id: modRole.role_id } });
  }
});
test("Final decisions require a claim and reason; closed cases cannot be overwritten", async () => {
  const n = await complaint();
  await patch(mod, n, { status: "resolved", reason: "Нарушение подтверждено" }).expect(409);
  await patch(mod, n, { status: "reviewed" }).expect(200);
  await patch(mod, n, { status: "resolved" }).expect(400);
  await patch(mod, n, { status: "resolved", reason: " " }).expect(400);
  const final = await patch(mod, n, { status: "resolved", reason: "Обстоятельства проверены" }).expect(200);
  assert.equal(final.body.decision_reason, "Обстоятельства проверены");
  assert.ok(final.body.decision_at);
  assert.equal(final.body.can_review, false);
  await patch(mod, n, { status: "reviewed" }).expect(409);
  await patch(mod, n, { status: "rejected", reason: "Перезаписать" }).expect(409);
});
test("Rejection records the reason, but cannot impose sanctions", async () => {
  const n = await complaint();
  await patch(mod, n, { status: "reviewed" }).expect(200);
  await patch(mod, n, { status: "rejected", reason: "Нарушение не найдено", content_action: "hide" }).expect(400);
  await patch(mod, n, { status: "rejected", reason: "Нарушение не найдено", ban: { reason: "Запрещено", duration_days: 7 } }).expect(400);
  const c = await patch(mod, n, { status: "rejected", reason: "Нарушение не найдено" }).expect(200);
  assert.equal(c.body.status, "rejected");
  assert.equal(c.body.ban_ref, null);
});
test("Complaint sanctions atomically ban the message author, not the reporter or topic author", async () => {
  const n = await complaint();
  const authorAgent = request.agent(app);
  await authorAgent.post("/api/auth/login").set("Origin", origin).send({ login: "Author", password }).expect(200);
  await patch(admin, n, { status: "reviewed" }).expect(200);
  await patch(admin, n, { status: "resolved", reason: "Подтверждён спам",
    target_user_id: reporterId, ban: { reason: "Спам в сообщении", duration_days: 7 },
  }).expect(400);
  const result = await patch(admin, n, { status: "resolved", reason: "Подтверждён спам",
    content_action: "hide", ban: { reason: "Спам в сообщении", duration_days: 7 },
  }).expect(200);
  assert.equal(result.body.reviewed_by_user_id, null);
  assert.equal(result.body.ban_ref.reason, "Спам в сообщении");
  const ban = await db.ban.findUniqueOrThrow({ where: { ban_id: result.body.ban_id } });
  assert.equal(ban.banned_user_id, authorId);
  assert.ok(ban.admin_id);
  assert.equal(ban.moderator_user_id, null);
  assert.equal((await db.user.findUniqueOrThrow({ where: { user_id: reporterId } })).account_status, "active");
  assert.equal(await db.userSession.count({ where: { user_id: authorId, ended_at: null } }), 0);
  await authorAgent.get("/api/me").expect(403);
  assert.equal((await db.message.findUniqueOrThrow({ where: { message_id: message } })).status, "hidden");
});
test("Invalid sanctions roll back the decision and content change together", async () => {
  const n = await complaint();
  await patch(mod, n, { status: "reviewed" }).expect(200);
  await patch(mod, n, { status: "resolved", reason: "Повторная блокировка",
    content_action: "delete", ban: { reason: "Повторная блокировка", duration_days: 3 },
  }).expect(409);
  assert.equal((await db.complaint.findUniqueOrThrow({ where: { complaint_id: n } })).status, "reviewed");
  assert.equal((await db.message.findUniqueOrThrow({ where: { message_id: message } })).status, "hidden");
  const profile = await complaint("user");
  await patch(mod, profile, { status: "reviewed" }).expect(200);
  await patch(mod, profile, { status: "resolved", reason: "Нет материала", content_action: "hide" }).expect(400);
  assert.equal((await db.complaint.findUniqueOrThrow({ where: { complaint_id: profile } })).decision_at, null);
});
test("Self-ban is rejected; a moderator decision retains correct attribution", async () => {
  const n = (await db.complaint.create({ data: {
    reporter_id: reporterId, target_user_id: modId, reason: "Проверка самоблокировки",
  } })).complaint_id;
  await patch(mod, n, { status: "reviewed" }).expect(200);
  await patch(mod, n, { status: "resolved", reason: "Проверка", ban: { reason: "Самоблокировка", duration_days: null } }).expect(400);
  await patch(mod, n, { status: "rejected", reason: "Нарушений нет" }).expect(200);
  const event = await db.moderationEvent.findFirstOrThrow({ where: { action: "complaint_rejected", reason: `Жалоба #${n}: Нарушений нет` } });
  assert.equal(event.executor_user_id, modId);
  assert.equal(event.executor_admin_id, null);
});