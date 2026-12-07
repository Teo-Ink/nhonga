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

test('the home page stays inside its weight budget', async ({ request }) => {
  // 210 KB before the sprite, 164 KB after (demo catalogue, 7 Dec 2026). The
  // budget leaves room for longer titles, not for a new section of inline SVG.
  const html = await (await request.get('/')).text();
  expect(html.length).toBeLessThan(185_000);
});
