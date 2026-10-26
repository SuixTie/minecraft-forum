import "dotenv/config";
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
try {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email || !email.includes("@"))
    throw new Error(
      "Usage: npm run admin:grant -w backend -- email@example.com",
    );
  const user = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7391022)`;
    const target = await tx.user.findUnique({ where: { email } });
    if (!target || target.account_status !== "active")
      throw new Error("Register an active account with this email first");
    const role = await tx.role.upsert({
      where: { name: "admin" },
      create: { name: "admin", description: "Администратор форума" },
      update: {},
    });
    const updated = await tx.user.update({
      where: { user_id: target.user_id },
      data: { role_id: role.role_id },
    });
    await tx.moderationEvent.create({
      data: {
        executor_type: "system",
        target_user_id: target.user_id,
        action: "bootstrap_admin",
        reason: "Роль назначена через серверную команду владельца",
      },
    });
    return updated;
  });
  console.log(
    `Administrator role granted to ${user.username}. Sign in again or refresh the page.`,
  );
} catch (error) {
  console.error(
    error instanceof Error
      ? error.message
      : "Failed to grant administrator role",
  );
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
