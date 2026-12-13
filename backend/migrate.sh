#!/bin/sh
# One-shot job (migrator image): applies migrations and the idempotent seed, then exits.
# The deploy runs it to completion before starting the new API container.
set -eu

./node_modules/.bin/prisma migrate deploy
node dist/prisma/seed.js
