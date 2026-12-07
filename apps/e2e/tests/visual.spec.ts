import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers';

// QA-04: six pages, compared with a stored picture at phone and desktop width.
// A difference means the page looks different, wanted or not: read
// docs/runbooks/testes-visuais.md before replacing a picture.
//
// What keeps two runs identical:
//  - a freshly seeded database (the demo catalogue is the same every time);
//  - pictures and ad creatives replaced by a flat grey, so nothing depends on
//    an outside image host;
//  - tests/visual/still.css, which hides dates, counters and the text cursor.
const still = fileURLToPath(new URL('./visual/still.css', import.meta.url));

const GREY = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#d9d9d9"/></svg>',
);

async function steady(page: Page): Promise<void> {
  const grey = { status: 200, contentType: 'image/svg+xml', body: GREY };
  await page.route('**/_next/image**', (route) => route.fulfill(grey));
  await page.route('**/ph?**', (route) => route.fulfill(grey));
  await page.route(/^https?:\/\/(?!localhost)/, (route) =>
    route.request().resourceType() === 'image' ? route.fulfill(grey) : route.abort(),
  );
}

async function shot(page: Page, name: string): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot(`${name}.png`, {
    fullPage: true,
    animations: 'disabled',
    stylePath: still,
    // Two runs on one machine are identical. The allowance covers a few
    // anti-aliasing pixels; one changed word or icon is well above it.
    maxDiffPixels: 50,
  });
}

// The stored pictures are the ones the CI runner draws. On another machine
// the fonts come out slightly different, so a plain local run skips these;
// VISUAL=1 runs them anyway (to check they are stable, with --update-snapshots).
test.skip(!process.env['CI'] && !process.env['VISUAL'], 'visual snapshots run in CI');

test.beforeEach(async ({ page }) => steady(page));

test('home', async ({ page }) => {
  await page.goto('/');
  // The banner changes slide by itself: stop it and hold the first slide.
  await page.locator('.deckbanner__pause:visible').click();
  await page.locator('.deckbanner__dot:visible').first().click();
  await page.mouse.move(0, 0);
  await shot(page, 'home');
});

test('search results', async ({ page }) => {
  await page.goto('/pesquisa?q=toyota');
  await shot(page, 'search');
});

test('a listing', async ({ page }) => {
  await page.goto('/produto/nissan-almera-2013');
  await shot(page, 'listing');
});

test('sign-in', async ({ page }) => {
  await page.goto('/entrar');
  await shot(page, 'sign-in');
});

test('new listing', async ({ page }) => {
  await signIn(page, undefined, '/vender/novo');
  await shot(page, 'new-listing');
});

test('wallet', async ({ page }) => {
  // The wallet belongs to a shop, and a shop starts with a first listing. The
  // listing is removed again so the catalogue the other pictures show does not
  // change; the shop and its wallet stay.
  await signIn(page, undefined, '/vender');
  const made = await page.request.post('/api/listings', {
    data: {
      title: 'Mesa de escritório',
      category: 'casa',
      priceCents: 2_500_00,
      description: 'Mesa de escritório em bom estado.',
      shopName: 'Loja Visual',
    },
  });
  expect(made.status(), await made.text()).toBe(201);
  const { id } = (await made.json()) as { id: string };
  const gone = await page.request.delete(`/api/listings/${id}`);
  expect(gone.ok()).toBe(true);
  await page.goto('/vender');
  await shot(page, 'wallet');
});
