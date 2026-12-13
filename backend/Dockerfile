# syntax=docker/dockerfile:1

# Two images from one build:
#   (default) api      the long-running API, without the Prisma CLI and its tooling
#   --target migrator  one-shot job (migrations + seed): the api image plus one layer with the
#                      Prisma CLI, so a host that pulls both only stores that layer once more
# Same Node as package.json#volta (it bundles npm 11.21.3)
# Pinned by digest (Dependabot bumps tag and digest together): a retagged image cannot slip in
FROM node:24.24.0-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS base
WORKDIR /app
ENV NODE_ENV=production

FROM base AS build
# prisma.config.ts requires DATABASE_URL even for `prisma generate`; no database is reached here
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
COPY package.json package-lock.json .npmrc ./
RUN npm ci --include=dev
COPY . .
RUN npm run build

FROM base AS api-deps
COPY package.json package-lock.json .npmrc ./
# --omit=optional also drops the optional peers (Prisma CLI, TypeScript): ~435 MB -> ~160 MB
RUN npm ci --omit=dev --omit=optional && npm cache clean --force \
  # The client only loads the PostgreSQL query compiler: drop the other databases' (~50 MB)
  && find node_modules/@prisma/client/runtime -type f \
    \( -name '*mysql*' -o -name '*sqlite*' -o -name '*sqlserver*' -o -name '*cockroachdb*' \) -delete

FROM base AS api
ENV PORT=3000
# The API never runs a package manager: remove npm, npx, corepack and yarn from the runtime
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* \
  /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY --from=api-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 3000
# Sends the origin secret too: the API rejects any request without it in production
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s \
  CMD wget -qO- --header "X-Origin-Verify: ${ORIGIN_VERIFY_SECRET:-}" \
    "http://127.0.0.1:${PORT}/api/health" > /dev/null || exit 1
CMD ["node", "dist/src/main.js"]

FROM base AS migrator-deps
COPY package.json package-lock.json .npmrc ./
# The Prisma CLI is a dev dependency and an optional peer of @prisma/client, so --omit=dev keeps it
RUN npm ci --omit=dev
# Keep only what the api image lacks: the packages --omit=optional left out (lockfile flags)
RUN node -e ' \
  const { cpSync, existsSync } = require("node:fs"); \
  const { packages } = require("./package-lock.json"); \
  for (const [path, meta] of Object.entries(packages)) { \
    if (path && !meta.dev && (meta.optional || meta.devOptional) && existsSync(path)) { \
      cpSync(path, `/extras/${path}`, { recursive: true, verbatimSymlinks: true }); \
    } \
  }'

FROM api AS migrator
COPY --from=migrator-deps /extras/node_modules ./node_modules
COPY prisma.config.ts migrate.sh ./
COPY prisma ./prisma
HEALTHCHECK NONE
ENTRYPOINT ["./migrate.sh"]
CMD []

# Default target (last stage): the API
FROM api
