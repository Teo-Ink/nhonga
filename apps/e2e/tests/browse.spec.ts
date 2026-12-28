import { expect, test } from '@playwright/test';
import { freshPhone, signIn } from './helpers';

// Flow 1 — find something: search from the home page, open a listing.
test('search from the home page and open a listing', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const box = page.getByRole('combobox', { name: /Pesquisar/ });
  await box.fill('toyota');
  await box.press('Enter');
  await page.waitForURL(/\/pesquisa/);
  const first = page.getByRole('link', { name: /Toyota/ }).first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page).toHaveURL(/\/produto\//);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Toyota');
  // Contact is the point of a classifieds site.
  await expect(page.getByRole('link', { name: /WhatsApp/ }).first()).toBeVisible();
});

// Flow 2 — browse a category, sort by price.
test('browse a category and sort by lowest price', async ({ page }) => {
  await page.goto('/categoria/viaturas');
  await expect(page.getByRole('heading', { level: 1, name: /viaturas à venda/ })).toBeVisible();
  await page
    .getByRole('combobox', { name: 'Ordenar' })
    .selectOption({ label: 'Preço: mais baixo' });
  await page.waitForURL(/sort=price_asc/);
  const prices = await page
    .locator('article .lrow__price')
    .evaluateAll((els) =>
      els.map((e) => Number((/[\d.]+/.exec(e.textContent ?? '')?.[0] ?? '0').replace(/\./g, ''))),
    );
  expect(prices.length).toBeGreaterThan(1);
  expect([...prices].sort((a, b) => a - b)).toEqual(prices);
});

// Flow 3 — report a listing, without an account.
test('report a suspicious listing', async ({ page }) => {
  await page.goto('/produto/nissan-almera-2013');
  await page.getByRole('button', { name: /Denunciar anúncio/ }).click();
  await page.getByRole('combobox', { name: 'Motivo' }).selectOption({ label: 'Fraude ou burla' });
  await page.getByRole('button', { name: 'Enviar denúncia' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'denúncia foi registada' }),
  ).toBeVisible();
});

// AUD-67: the favourites page asks for the saved listings themselves, and a
// signed-in person finds them on another device.
test('a saved listing shows in favourites, also on another device', async ({ page, browser }) => {
  const phone = await signIn(page, freshPhone(), '/pesquisa');
  const heart = page.locator('.favbtn').first();
  const [saved] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith('/api/favorites') && r.request().method() === 'POST',
    ),
    heart.click(),
  ]);
  expect(saved.ok()).toBe(true);
  await page.goto('/favoritos');
  await expect(page.locator('.grid--listings > *')).toHaveCount(1);

  // The same person, on a browser that never saw the heart.
  const { cookies } = await page.context().storageState();
  const other = await browser.newContext({ baseURL: 'http://localhost:3101', locale: 'pt-MZ' });
  await other.addCookies(cookies);
  const there = await other.newPage();
  await there.goto('/favoritos');
  await expect(there.locator('.grid--listings > *')).toHaveCount(1);
  await other.close();
  expect(phone).toBeTruthy();
});
