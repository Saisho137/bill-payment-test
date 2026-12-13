#!/bin/sh
# Migrations and the idempotent seed run before the API accepts traffic
set -eu

./node_modules/.bin/prisma migrate deploy
node dist/prisma/seed.js
exec node dist/src/main.js
