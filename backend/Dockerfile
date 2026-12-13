# syntax=docker/dockerfile:1

# Same Node as package.json#volta (it bundles npm 11.21.3)
FROM node:24.24.0-alpine AS base
WORKDIR /app

FROM base AS build
# prisma.config.ts requires DATABASE_URL even for `prisma generate`; no database is reached here
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run build

FROM base AS prod-deps
COPY package.json package-lock.json .npmrc ./
# prisma stays in dependencies: the container applies migrations on start
RUN npm ci --omit=dev && npm cache clean --force

FROM base AS runtime
ENV NODE_ENV=production \
    PORT=3000
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json prisma.config.ts docker-entrypoint.sh ./
COPY --chown=node:node prisma ./prisma
USER node
EXPOSE 3000
# Sends the origin secret too: the API rejects any request without it in production
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s \
  CMD wget -qO- --header "X-Origin-Verify: ${ORIGIN_VERIFY_SECRET:-}" \
    "http://127.0.0.1:${PORT}/api/health" > /dev/null || exit 1
ENTRYPOINT ["./docker-entrypoint.sh"]
