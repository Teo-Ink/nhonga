import { expect, test } from '@playwright/test';

// UX-32 — the first visit: a short welcome on phones, once, and a way to carry
// on by phone for someone who starts selling on a computer.
test('a phone is welcomed once, and not again', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const hello = page.getByText('Bem-vindo! Veja à vontade, sem conta.');
  await expect(hello).toBeVisible();
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(hello).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(hello).toHaveCount(0);
});

test('a computer has no welcome strip', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.getByText('Bem-vindo! Veja à vontade')).toBeHidden();
});

test('selling on a computer shows a code to carry on by phone', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/vender/novo');
  await expect(page.getByText(/Leia este código com a câmara/)).toBeVisible();
  const r = await page.request.get('/api/qr/vender');
  expect(r.headers()['content-type']).toContain('image/svg+xml');
  expect(await r.text()).toContain('<svg');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText(/Leia este código com a câmara/)).toBeHidden();
});
