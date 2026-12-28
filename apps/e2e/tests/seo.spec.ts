import { expect, test } from '@playwright/test';

// SEO-01: what search engines are given.
test('every listing can be reached through the results pages', async ({ page, request }) => {
  await page.goto('/pesquisa');
  const seen = new Set<string>();
  let pages = 0;
  for (;;) {
    pages += 1;
    for (const href of await page
      .locator('article a[href^="/produto/"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('href') ?? '')))
      seen.add(href);
    const next = page.getByRole('link', { name: 'Seguinte' });
    if ((await next.count()) === 0) break;
    await next.click();
    await page.waitForURL(new RegExp(`page=${pages + 1}`));
  }
  expect(pages).toBeGreaterThan(1);
  const map = await (await request.get('/sitemap.xml')).text();
  const listed = [...map.matchAll(/\/produto\/([^<]+)</g)].map((m) => m[1]);
  expect(listed.length).toBeGreaterThan(24);
  expect(seen.size).toBeGreaterThanOrEqual(listed.length - 1);
});

test('what does not exist answers 404', async ({ request }) => {
  for (const path of [
    '/categoria/nao-existe',
    '/categoria/viaturas?page=0',
    '/categoria/viaturas?page=80',
    '/loja/nao-existe',
    '/produto/nao-existe',
  ])
    expect((await request.get(path)).status(), path).toBe(404);
});

test('categories have their own words, address and trail; searches stay out', async ({ page }) => {
  await page.goto('/categoria/viaturas?sort=price_asc');
  await expect(page).toHaveTitle('Carros à venda em Moçambique | Nhonga');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    /\/categoria\/viaturas$/,
  );
  await page.goto('/pesquisa?q=toyota');
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/);
  await page.goto('/produto/toyota-corolla-2016');
  const ld = JSON.parse(
    (await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}',
  ) as { '@graph': { '@type': string; offers?: { url: string } }[] };
  expect(ld['@graph'].map((x) => x['@type'])).toEqual(['BreadcrumbList', 'Product']);
  expect(ld['@graph'][1]?.offers?.url).toMatch(/^https?:\/\//);
});
