import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests of the web site (P1-05) against the real API and a Postgres
 * database loaded with the demo catalogue. Three projects: a 360 px phone
 * viewport (the screen most Mozambican visitors use), desktop Chromium and
 * desktop Firefox. `--project=mobile-360` runs only the first.
 *
 * Needs, before `pnpm --filter @nhonga/e2e e2e`:
 *   - the api and web builds (`pnpm build`);
 *   - E2E_DATABASE_URL: an empty, disposable database. The API's migrate script
 *     loads the demo catalogue into it (SEED_DEMO=1).
 * The two `visual-*` projects compare pages with stored pictures (QA-04).
 * They need a freshly seeded database and the browser the pictures were made
 * with, so they are run on their own, first, in CI (docs/runbooks/testes-visuais.md).
 * Playwright starts both servers itself. In CI, `npx playwright install
 * chromium firefox`; locally, PLAYWRIGHT_CHROME_PATH can point at an installed Chrome.
 */
export const E2E_ADMIN_TOKEN = 'e2e-bootstrap-token-0123456789-abcdefghij';
const API_PORT = 3100;
const WEB_PORT = 3101;
const db = process.env['E2E_DATABASE_URL'] ?? 'postgres://postgres:pg@localhost/nh_e2e';
const chrome = process.env['PLAYWRIGHT_CHROME_PATH'];
const chromium = chrome ? { launchOptions: { executablePath: chrome } } : {};
const VISUAL = /visual\.spec\.ts$/;

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    locale: 'pt-MZ',
    trace: 'retain-on-failure',
  },
  // QA-02: the phone layout stays the main target; the same tests also run at
  // desktop width and in a second engine, because the header, the menus and
  // the forms are laid out differently there.
  // QA-04: visual.spec.ts runs only in the two visual projects, and they only
  // run it. Baselines live in tests/__screenshots__/<project>/.
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
  projects: [
    {
      name: 'visual-360',
      testMatch: VISUAL,
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 360, height: 780 },
        deviceScaleFactor: 1,
        browserName: 'chromium',
        ...chromium,
      },
    },
    {
      name: 'visual-1280',
      testMatch: VISUAL,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, ...chromium },
    },
    {
      name: 'mobile-360',
      testIgnore: VISUAL,
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 360, height: 780 },
        browserName: 'chromium',
        ...chromium,
      },
    },
    {
      name: 'desktop-1280',
      testIgnore: VISUAL,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, ...chromium },
    },
    {
      name: 'firefox-1280',
      testIgnore: VISUAL,
      use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: [
    {
      command: 'node ../api/scripts/migrate.mjs && node ../api/dist/main.js',
      url: `http://localhost:${API_PORT}/health/live`,
      reuseExistingServer: !process.env['CI'],
      timeout: 120_000,
      env: {
        DATABASE_URL: db,
        SEED_DEMO: '1',
        NODE_ENV: 'staging',
        PORT: String(API_PORT),
        SMS_MODE: 'mock',
        PAYMENTS_MODE: 'mock',
        CHECKOUT_MODE: 'mock',
        // MSG-WA: accept WhatsApp notices without calling Meta.
        WHATSAPP_MODE: 'mock',
        // BUY-01: the whole flow with pretend money, as on staging.
        PROTECTED_PURCHASE: 'simulated',
        OTP_RESEND_COOLDOWN_SECONDS: '1',
        OTP_MAX_GLOBAL_HOUR: '100000',
        // Many sign-ins from one address in a few minutes.
        SHARED_LIMIT_SCALE: '100',
        OTP_MAX_PER_NUMBER_DAY: '1000',
        // The staff tests sign the same admin in on every run.
        OTP_MAX_PER_NUMBER_WINDOW: '1000',
        LOG_LEVEL: 'warn',
        // Lets the staff tests make the first admin (SEC-02); it stops working
        // once that admin exists.
        ADMIN_API_TOKEN: E2E_ADMIN_TOKEN,
      },
    },
    {
      command: `pnpm --dir ../web exec next start -p ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}/api/health`,
      reuseExistingServer: !process.env['CI'],
      timeout: 120_000,
      env: {
        API_URL: `http://localhost:${API_PORT}`,
        SESSION_COOKIE_INSECURE: '1',
        CHECKOUT_SIMULATOR: '1',
        // The suite signs in more than 20 times in ten minutes from one address.
        SHARED_LIMIT_SCALE: '100',
      },
    },
  ],
});
