import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcrypt";
import { z } from "zod";

// Server-only bootstrap: password comes from stdin, never argv or source code.
const db = new PrismaClient();
try {
  const login = z.string().trim().min(3).max(50)
    .regex(/^[\p{L}\p{N}_-]+$/u).parse(process.argv[2]);
  if (process.stdin.isTTY)
    throw new Error("Use: npm run admin:create -w backend -- LOGIN < private-password-file");
  let input = "";
  for await (const chunk of process.stdin) {
    input += chunk.toString();
    if (Buffer.byteLength(input) > 1024) throw new Error("Password input is too long");
  }
  const password = input.replace(/\r?\n$/, "");
  if (password.length < 10 || Buffer.byteLength(password) > 72)
    throw new Error("Password must contain at least 10 characters and at most 72 UTF-8 bytes");
  const password_hash = await bcrypt.hash(password, 12);
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7391022)`;
    if (await tx.user.findFirst({ where: { username: { equals: login, mode: "insensitive" } } }) ||
        await tx.admin.findFirst({ where: { login: { equals: login, mode: "insensitive" } } }))
      throw new Error("Login already exists; no existing account was modified");
    const role = await tx.role.upsert({
      where: { name: "admin" },
      create: { name: "admin", description: "Администратор форума" },
      update: {},
    });
    const admin = await tx.admin.create({
      data: { login, password_hash, role_id: role.role_id },
    });
    await tx.moderationEvent.create({
      data: { executor_type: "admin", executor_admin_id: admin.admin_id,
        action: "bootstrap_admin", reason: "Администратор создан серверной командой владельца" },
    });
  });
  console.log(`Administrator ${login} created in forum_schema.admin. Sign in using the login.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Failed to create administrator");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
