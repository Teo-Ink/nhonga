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

// SITE-04, SITE-05, SEC-28.
test('who runs the site, where to report a weakness, and share pictures on every kind of page', async ({
  page,
  request,
}) => {
  await page.goto('/sobre');
  await expect(page.getByRole('heading', { level: 1, name: 'Sobre o Nhonga' })).toBeVisible();
  await expect(page.getByText('TC Consultoria e Soluções, SU, Lda.').first()).toBeVisible();
  await expect(
    page.getByRole('contentinfo').getByRole('link', { name: 'Sobre o Nhonga' }),
  ).toHaveAttribute('href', '/sobre');

  const txt = await request.get('/.well-known/security.txt');
  expect(txt.status()).toBe(200);
  expect(txt.headers()['content-type']).toContain('text/plain');
  const body = await txt.text();
  expect(body).toMatch(/^Contact: mailto:\S+@\S+$/m);
  const expires = new Date(/^Expires: (.+)$/m.exec(body)![1]!);
  expect(expires.getTime()).toBeGreaterThan(Date.now());

  await page.goto('/categoria/telemoveis');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /icon-512/);

  await page.goto('/pesquisa');
  await page.locator('article a[href^="/produto/"]').first().click();
  await page.locator('a[href^="/loja/"]').first().click();
  await page.waitForURL(/\/loja\//);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /icon-512/);
  const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
  const graph = (JSON.parse(ld!) as { '@graph': Array<{ '@type': string; url?: string }> })[
    '@graph'
  ];
  expect(graph.map((g) => g['@type'])).toEqual(['BreadcrumbList', 'Organization']);
  expect(graph[1]!.url).toBe(page.url().replace(/\?.*$/, ''));
});
