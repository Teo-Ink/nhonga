import { expect, test } from '@playwright/test';

// AI-02 / AI-08: "Modo IA" turns a sentence into the best five listings. The
// AI call is stubbed in the first test; what is tested is that the sentence is
// sent, what the AI understood is shown, and the link to all results keeps
// every filter.
test('Modo IA shows the top 5 and what it understood', async ({ page }) => {
  let sent: unknown = null;
  await page.route('**/api/deals/ai-top', async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        understood: {
          query: 'toyota',
          category: 'viaturas',
          province: 'MPM',
          maxPriceCents: 50_000_000,
          sort: 'price_asc',
        },
        items: [],
        total: 0,
        configured: true,
      }),
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Modo IA' }).click();
  const box = page.locator('.srchero__box--ai input[name="q"]');
  await expect(box).toBeVisible();
  await box.fill('Toyota até 500 mil em Maputo');
  await box.press('Enter');
  await page.waitForURL(/\/ia\?/);
  await expect(page.getByRole('heading', { name: 'Os 5 melhores para si' })).toBeVisible();
  await expect(page.locator('.aitop__chip')).toHaveText(['toyota', 'até 500.000 MT']);
  expect(sent).toEqual({ text: 'Toyota até 500 mil em Maputo' });
  const all = page.getByRole('link', { name: 'Ver todos os resultados' });
  const url = new URL((await all.getAttribute('href'))!, 'http://x');
  expect(url.pathname).toBe('/pesquisa');
  expect(url.searchParams.get('q')).toBe('toyota');
  expect(url.searchParams.get('category')).toBe('viaturas');
  expect(url.searchParams.get('province')).toBe('MPM');
  expect(url.searchParams.get('maxPrice')).toBe('50000000');
  expect(url.searchParams.get('sort')).toBe('price_asc');
});

test('Modo IA searches the words when the AI is not available', async ({ page }) => {
  // The test API has no AI key: the sentence is searched as words.
  await page.goto('/');
  await page.getByRole('button', { name: 'Modo IA' }).click();
  const box = page.locator('.srchero__box--ai input[name="q"]');
  await box.fill('nissan');
  await box.press('Enter');
  await page.waitForURL(/\/ia\?q=nissan/);
  await expect(page.getByText(/Modo IA não está disponível agora/)).toBeVisible();
  const items = page.locator('.aitop__item');
  await expect(items.first()).toBeVisible();
  expect(await items.count()).toBeLessThanOrEqual(5);
});
