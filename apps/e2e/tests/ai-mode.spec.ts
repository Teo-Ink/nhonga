import { expect, test } from '@playwright/test';

// AI-02: "Modo IA" turns a sentence into a search with filters. The AI call is
// stubbed here; what is tested is that the mode sends the sentence and that
// every filter the AI returns reaches the results page.
test('Modo IA sends the sentence and applies the filters it gets back', async ({ page }) => {
  let sent: unknown = null;
  await page.route('**/api/search/ai', async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        query: 'toyota',
        category: 'viaturas',
        province: 'MPM',
        maxPriceCents: 50_000_000,
        sort: 'price_asc',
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
  await page.waitForURL(/\/pesquisa\?/);
  const url = new URL(page.url());
  expect(sent).toEqual({ text: 'Toyota até 500 mil em Maputo' });
  expect(url.searchParams.get('q')).toBe('toyota');
  expect(url.searchParams.get('category')).toBe('viaturas');
  expect(url.searchParams.get('province')).toBe('MPM');
  expect(url.searchParams.get('maxPrice')).toBe('50000000');
  expect(url.searchParams.get('sort')).toBe('price_asc');
});

test('Modo IA falls back to a plain search when the AI is not available', async ({ page }) => {
  await page.route('**/api/search/ai', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ query: '', configured: false }),
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Modo IA' }).click();
  const box = page.locator('.srchero__box--ai input[name="q"]');
  await box.fill('bicicleta de montanha');
  await box.press('Enter');
  await page.waitForURL(/\/pesquisa\?/);
  expect(new URL(page.url()).searchParams.get('q')).toBe('bicicleta de montanha');
});
