# syntax=docker/dockerfile:1.7

FROM node:22-bookworm-slim AS builder
WORKDIR /app

# Note: Iranian cloud builders may set NPM_CONFIG_REGISTRY to a local npm mirror at build time
ARG NPM_CONFIG_REGISTRY=https://registry.npmjs.org
ENV NPM_CONFIG_REGISTRY=${NPM_CONFIG_REGISTRY}

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY index.html tsconfig.json vite.config.ts server.ts ./
COPY src ./src
COPY server ./server
COPY db ./db

RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    LOG_LEVEL=info \
    NASTARAN_DB_PATH=/app/data/nastaran-auth.sqlite \
    BACKUP_DIR=/var/backups/nastaran

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl tzdata postgresql-client \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /app/data /var/backups/nastaran \
    && chown -R node:node /app /var/backups/nastaran

COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/server.ts ./server.ts
COPY --from=builder --chown=node:node /app/server ./server
COPY --from=builder --chown=node:node /app/db ./db
COPY --from=builder --chown=node:node /app/src/locales ./src/locales
COPY --from=builder --chown=node:node /app/src/lib ./src/lib
COPY --from=builder --chown=node:node /app/src/types ./src/types

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT:-3000}/api/health" || exit 1

CMD ["node", "server.ts"]
