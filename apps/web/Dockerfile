# syntax=docker/dockerfile:1

# ─────────────────────────────────────────────────────────────────────────────
# Builder: install the workspace, build @nhonga/shared, then build the web app
# as a Next.js standalone bundle (next.config.mjs, NEXT_OUTPUT=standalone).
#
# NEXT_PUBLIC_* values are inlined into the browser bundle at build time, so
# they are build arguments, and an image is built per environment (the deploy
# workflow tags it <sha>-<environment>).
# ─────────────────────────────────────────────────────────────────────────────
FROM node:24-bookworm-slim AS builder
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @nhonga/web...

COPY packages/shared packages/shared
COPY apps/web apps/web

ARG NEXT_PUBLIC_DEMO_MODE=0
ARG NEXT_PUBLIC_SUPPORT_EMAIL=
ARG NEXT_PUBLIC_ADS_EMAIL=
ARG IMAGE_HOSTS=
ENV NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_DEMO_MODE=$NEXT_PUBLIC_DEMO_MODE \
    NEXT_PUBLIC_SUPPORT_EMAIL=$NEXT_PUBLIC_SUPPORT_EMAIL \
    NEXT_PUBLIC_ADS_EMAIL=$NEXT_PUBLIC_ADS_EMAIL \
    IMAGE_HOSTS=$IMAGE_HOSTS

RUN pnpm --filter @nhonga/shared build \
 && pnpm --filter @nhonga/web build

# ─────────────────────────────────────────────────────────────────────────────
# Runtime: slim, non-root, only the standalone server plus static assets.
# ─────────────────────────────────────────────────────────────────────────────
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3001 HOSTNAME=0.0.0.0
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

COPY --from=builder --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=builder --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=node:node /repo/apps/web/public ./apps/web/public

USER node
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# The standalone server listens on $HOSTNAME. On Fargate the runtime can set
# HOSTNAME to the task's own name (ip-10-0-x-x…), and the server then listens
# on that address only: the load balancer still reaches it, but the container
# health check on 127.0.0.1 fails and ECS replaces the task every few minutes
# (staging, 29 Nov 2026). Setting it on the command line cannot be overridden.
CMD ["sh", "-c", "HOSTNAME=0.0.0.0 exec node apps/web/server.js"]
