import { expect, test } from '@playwright/test';

// AUTH-10: sign in with Google/Facebook. The providers themselves are not
// reachable from tests, so this covers what the site does around them.

test('no Google/Facebook buttons while no provider is configured', async ({ page, request }) => {
  const res = await request.get('/api/auth/social/providers');
  expect(await res.json()).toEqual({ providers: [] });

  await page.goto('/entrar');
  await expect(page.getByRole('button', { name: /enviar código/i })).toBeVisible();
  await expect(page.locator('.social-btn')).toHaveCount(0);
});

test('a return from a provider that this browser did not start is refused', async ({ page }) => {
  // No pending sign-in cookie: a crafted link must not sign anyone in.
  await page.goto('/api/auth/social/google/callback?state=forged-state-value&code=stolen-code');
  await expect(page).toHaveURL(/\/entrar\?erro=social/);
  await expect(page.getByRole('alert').first()).toContainText(/não foi possível entrar/i);
  const cookies = await page.context().cookies();
  expect(cookies.find((c) => c.name === 'nhonga_session')).toBeUndefined();
});

test('starting with an unconfigured or unknown provider returns to sign-in', async ({ page }) => {
  await page.goto('/api/auth/social/google/start');
  await expect(page).toHaveURL(/\/entrar\?erro=social/);
  await page.goto('/api/auth/social/twitter/start');
  await expect(page).toHaveURL(/\/entrar\?erro=social/);
});

// LEGAL-01: the account cannot be opened without the data-transfer consent,
// and a paid service is refused unless the buyer asks for it to start now.
test('the sign-in asks for the data-transfer consent before sending a code', async ({ page }) => {
  await page.goto('/entrar');
  await page.getByRole('textbox', { name: /Telemóvel/ }).fill('84 123 4567');
  const box = page.getByRole('checkbox', { name: /fora de Moçambique/ });
  await expect(box).not.toBeChecked();
  await page.getByRole('button', { name: 'Enviar código' }).click();
  await expect(page.getByRole('alert').first()).toContainText(/assinale que aceita/);
  await expect(page.getByRole('textbox', { name: /Código recebido por SMS/ })).toHaveCount(0);
});

test('a paid service is refused without the request to start now', async ({ page }) => {
  const { signIn } = await import('./helpers');
  await signIn(page);
  const pro = await page.request.post('/api/wallet/pro', {
    data: { planCode: 'pro_loja', months: 1 },
  });
  expect(pro.status()).toBe(400);
  expect(JSON.stringify(await pro.json())).toMatch(/comece de imediato/);
  const boost = await page.request.post('/api/wallet/boost', {
    data: { productId: '00000000-0000-4000-8000-000000000000', planCode: 'destaque' },
  });
  expect(boost.status()).toBe(400);
  expect(JSON.stringify(await boost.json())).toMatch(/comece de imediato/);
});
