# Nhonga

A classifieds and sales marketplace for Mozambique, in Portuguese and English.
People advertise for free; a buyer and a seller can also deal through Compra
Protegida, where the money is held until the buyer has the product.

Status: on staging (`staging.nhonga.co.mz`), never yet in production. Public
launch is planned for 30 January 2027.

## What is in this repository

| Path                  | What it is                                                      |
| --------------------- | --------------------------------------------------------------- |
| `apps/web`            | The website: Next.js (App Router), server-rendered, plain CSS   |
| `apps/api`            | The API: NestJS, Drizzle, hand-written SQL migrations           |
| `apps/mobile`         | The app: React Native with Expo (uses **npm**, not pnpm)        |
| `apps/e2e`            | Browser tests: Playwright, with accessibility and visual checks |
| `packages/shared`     | Validation schemas and types used by web, API and app           |
| `infra/terraform`     | AWS (af-south-1): ECS Fargate, RDS PostgreSQL, S3, ALB, WAF     |
| `sites/tcconsultoria` | The company's own page                                          |
| `docs/runbooks`       | How to operate it: incidents, restore, secrets, migrations      |
| `docs/audit`          | Audits and what was done about them                             |

## Run it on your machine

You need Node 22 or newer, pnpm (through corepack) and PostgreSQL 16 or newer.
These steps were run from a fresh clone on 30 December 2026.

```bash
corepack enable
pnpm install
pnpm build

createdb nhonga
export DATABASE_URL="postgres://<user>:<password>@localhost/nhonga"
```

Terminal 1, the API on port 3000. The first start creates the tables and, with
`SEED_DEMO=1` on an empty database, loads a demo catalogue:

```bash
cd apps/api
SEED_DEMO=1 node scripts/migrate.mjs
NODE_ENV=staging PORT=3000 SMS_MODE=mock PAYMENTS_MODE=mock CHECKOUT_MODE=mock \
  WHATSAPP_MODE=mock PROTECTED_PURCHASE=simulated node dist/main.js
```

Terminal 2, the website on port 3001:

```bash
cd apps/web
API_URL=http://localhost:3000 SESSION_COOKIE_INSECURE=1 pnpm exec next start -p 3001
```

Open <http://localhost:3001>. In mock mode no SMS is sent, no money moves and
the sign-in code is written to the API's log.

## Checks

```bash
pnpm format:check && pnpm lint && pnpm typecheck && pnpm boundaries
pnpm test                      # web and shared; the API tests that need no database
cd apps/mobile && npm test     # the app's logic
```

The API's database tests need a throwaway database:

```bash
cd apps/api
TEST_DATABASE_URL="postgres://<user>:<password>@localhost/nhonga_test" pnpm test
```

Every pull request runs all of this in GitHub Actions, plus the browser tests,
a secret scan, a dependency audit and a Terraform scan. `main` only takes
changes whose checks pass. A merge to `main` deploys to staging; production
needs the owner's approval.

## Rules worth knowing before you change something

- Secrets live in AWS Secrets Manager. Never in this repository.
- Migrations are hand-written SQL in `apps/api/drizzle/`, numbered, and follow
  "expand, then contract" (`docs/runbooks/migracoes.md`).
- Validation belongs in `packages/shared` and is enforced by the API, not only
  by the website or the app.
- The app's JavaScript ships over the air; anything native needs a new store build.

More: [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) and
[`docs/runbooks/`](docs/runbooks/).
