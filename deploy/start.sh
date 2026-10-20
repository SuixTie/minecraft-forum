#!/bin/sh
set -eu
: "${DATABASE_URL:?Set DATABASE_URL to a PostgreSQL connection URL}"
: "${JWT_SECRET:?Set JWT_SECRET to at least 32 random characters}"
# Both operations are idempotent. Never use prisma migrate dev/db push in production.
if [ -n "${DIRECT_DATABASE_URL:-}" ]; then
  # Neon/PgBouncer transaction pooling must not hold migration advisory locks.
  DATABASE_URL="$DIRECT_DATABASE_URL" npm run db:migrate
else
  npm run db:migrate
fi
if [ "${SEED_ON_START:-true}" = "true" ]; then
  node backend/dist/prisma/seed.js
fi
exec node backend/dist/src/index.js
