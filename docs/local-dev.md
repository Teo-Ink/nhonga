# Local development

The steps to run Nhonga on a laptop are in the [README](../README.md#run-it-on-your-machine).
This page keeps the details that do not fit there.

## Settings the API reads

| Variable                                   | For local work | What it does                                          |
| ------------------------------------------ | -------------- | ----------------------------------------------------- |
| `DATABASE_URL`                             | required       | The PostgreSQL database                               |
| `SEED_DEMO`                                | `1`            | Loads the demo catalogue into an empty database       |
| `NODE_ENV`                                 | `staging`      | JSON logs; never `production` on a laptop             |
| `SMS_MODE`                                 | `mock`         | Sign-in codes go to the log, not to a phone           |
| `PAYMENTS_MODE`, `CHECKOUT_MODE`           | `mock`         | No payment provider is called                         |
| `WHATSAPP_MODE`                            | `mock`         | WhatsApp notices are accepted without calling Meta    |
| `PROTECTED_PURCHASE`                       | `simulated`    | Compra Protegida with pretend money; unset, it is off |
| `ANTHROPIC_API_KEY`                        | optional       | Modo IA, the assistant, voice and photo search        |
| `SHARED_LIMIT_SCALE`                       | optional       | Multiplies the abuse limits; the browser tests use it |
| `OTP_RESEND_COOLDOWN_SECONDS` and the like | optional       | See `apps/api/src/modules/auth/otp-limits.ts`         |

The full list, with the production values, is in `infra/terraform/envs/`.

## Browser tests

```bash
cd apps/e2e
pnpm exec playwright install chromium firefox
E2E_DATABASE_URL="postgres://<user>:<password>@localhost/nhonga_e2e" pnpm exec playwright test
```

They start the API and the website themselves, against an empty database that
they seed. The visual snapshots are drawn in CI only, so that fonts match.

## The app

```bash
cd apps/mobile
npm install
EXPO_PUBLIC_API_URL=http://<your-laptop-ip>:3000 npx expo start
```

Store builds and over-the-air updates: `docs/runbooks/` (search for "app").
