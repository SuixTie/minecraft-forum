import { app } from './app.js';
import { db } from './core.js';
await db.$connect();
const server = app.listen(Number(process.env.PORT ?? 3000), '0.0.0.0', () =>
  console.log('Forum started on port', process.env.PORT ?? 3000),
);
async function shutdown() {
  server.close(async () => {
    await db.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
