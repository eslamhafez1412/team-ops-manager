#!/bin/sh
# Apply the schema, then create the first owner when asked, then serve.
set -e

echo "applying migrations…"
npx prisma migrate deploy

if [ "${SEED_ON_START:-false}" = "true" ]; then
  echo "seeding departments, agents and the owner account…"
  # The container already has the values in its environment; `npm run seed` would look
  # for a .env file the image does not ship.
  node scripts/seed.mjs
fi

echo "starting the server on :${PORT:-3000}"
exec node dist/src/server.js
