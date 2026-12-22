#!/bin/sh
# Apply the schema, then create the first owner when asked, then serve.
set -e

echo "applying migrations…"
npx prisma migrate deploy

if [ "${SEED_ON_START:-false}" = "true" ]; then
  echo "seeding departments, agents and the owner account…"
  npm run seed
fi

echo "starting the server on :${PORT:-3000}"
exec node dist/src/server.js
