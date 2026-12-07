import { expect, test } from '@playwright/test';

// PERF-01: icons are short references into one sprite file instead of full
// shapes repeated through the page, and the home page has a weight budget.
test('icons come from one sprite that the browser may keep', async ({ page, request }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const href = await page.locator('svg.ico use').first().getAttribute('href');
  expect(href).toMatch(/^\/icons\.svg\?v=[0-9a-f]{8}#[a-z0-9-]+$/);

  const sprite = await request.get(href!.split('#')[0]!);
  expect(sprite.status()).toBe(200);
  expect(sprite.headers()['content-type']).toContain('image/svg+xml');
  expect(sprite.headers()['cache-control']).toContain('immutable');

  // Every icon on the page points at a shape the sprite has, and is drawn.
  const body = await sprite.text();
  const names = await page
    .locator('svg.ico use')
    .evaluateAll((uses) => [...new Set(uses.map((u) => u.getAttribute('href')!.split('#')[1]))]);
  expect(names.length).toBeGreaterThan(5);
  for (const name of names) expect(body).toContain(`<symbol id="${name}" `);
  const drawn = await page
    .locator('header svg.ico use')
    .first()
    .evaluate((u) => (u as SVGUseElement).getBBox().width);
  expect(drawn).toBeGreaterThan(0);
});

test('the home page does not grow back', async ({ request }) => {
  const html = await (await request.get('/')).text();
  // Icons are references: full shapes are left only in the few brand marks.
  // (Before the sprite the page had about 190 <path> elements.)
  expect((html.match(/<path/g) ?? []).length).toBeLessThan(20);
  // A listing card's picture offers a handful of widths, not eleven.
  const srcsets = [...html.matchAll(/srcSet="([^"]*)"/gi)].map((m) => m[1]!.split(', ').length);
  for (const n of srcsets) expect(n).toBeLessThanOrEqual(8);
  // The whole document: 242 KB before PERF-01, about 182 KB after, on the demo
  // catalogue. The size moves with the listings shown, so the limit is loose;
  // the two checks above are the precise ones.
  expect(html.length).toBeLessThan(215_000);
});
