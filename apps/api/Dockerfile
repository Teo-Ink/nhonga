# syntax=docker/dockerfile:1

# ─────────────────────────────────────────────────────────────────────────────
# Builder: install the whole workspace, build shared + api, then use
# `pnpm deploy` to produce a self-contained bundle for the api alone with its
# workspace dependency (@nhonga/shared) copied in and dev dependencies dropped.
# ─────────────────────────────────────────────────────────────────────────────
FROM node:24-bookworm-slim AS builder
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

# Copy only what the install needs first, so a code change does not bust the
# dependency cache layer.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

# Now the sources.
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @nhonga/shared build \
 && pnpm --filter @nhonga/api build \
 && pnpm --filter @nhonga/api deploy --prod /out

# ─────────────────────────────────────────────────────────────────────────────
# Runtime: slim, non-root, only the bundle.
# ─────────────────────────────────────────────────────────────────────────────
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app

# The runtime installs nothing, so it carries no installer: npm, npx, corepack
# and yarn are removed (the image scan flagged 20 HIGH advisories in the copy
# of `tar` that ships inside npm). Debian's security updates are applied on top
# of the base image, which lags them by days or weeks (6 HIGH on 7 Dec 2026:
# pam, zstd, zlib). The scan in the deploy workflow blocks the deploy on either.
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
          /usr/local/bin/yarn /usr/local/bin/yarnpkg

# node:*-slim ships a non-root `node` user (uid 1000). Run as it.
COPY --from=builder --chown=node:node /out/node_modules ./node_modules
COPY --from=builder --chown=node:node /out/dist ./dist
COPY --from=builder --chown=node:node /out/package.json ./package.json
# Migrations run at start-up (scripts/migrate.mjs), so the SQL travels with
# the image: drizzle's journaled files plus the hand-written 0016+ files.
COPY --from=builder --chown=node:node /repo/apps/api/drizzle ./drizzle
COPY --from=builder --chown=node:node /repo/apps/api/scripts/migrate.mjs /repo/apps/api/scripts/manual-migrations.mjs ./scripts/
# Demo data, loaded only when SEED_DEMO=1 on an empty non-production database.
COPY --from=builder --chown=node:node /repo/apps/api/scripts/seed.sql /repo/apps/api/scripts/districts.sql /repo/apps/api/scripts/reference.sql ./scripts/
# Fonts for the banner PNGs (BAN-01): the slim image has none.
COPY --from=builder --chown=node:node /repo/apps/api/assets ./assets

USER node
EXPOSE 3000

# Liveness for orchestrators that read HEALTHCHECK. ECS uses its own container
# health check (see the ecs-service module), but this keeps `docker run` honest.
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Migrate first (advisory-locked, so parallel tasks take turns), then serve.
# A failed migration exits non-zero and the task never starts serving.
CMD ["sh", "-c", "node scripts/migrate.mjs && exec node dist/main.js"]
