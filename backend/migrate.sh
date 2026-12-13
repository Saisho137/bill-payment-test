#!/bin/sh
# One-shot job (migrator image): applies migrations and the idempotent seed, then exits.
# The deploy runs it to completion before starting the new API container.
set -eu

# The CLI entry point directly: the image has no npm and no .bin links for it.
# The Prisma CLI and the pg driver spell TLS verification differently: the CLI takes sslcert +
# sslaccept=strict (it ignores sslrootcert), pg (the seed) takes sslmode=verify-full + sslrootcert
DATABASE_URL="${MIGRATE_DATABASE_URL:-$DATABASE_URL}" node node_modules/prisma/build/index.js migrate deploy
node dist/prisma/seed.js
