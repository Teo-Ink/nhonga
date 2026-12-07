import { expect, test } from '@playwright/test';
import { freshPhone, signIn } from './helpers';

// The top-up form offers every wallet the payment provider is set up for. With
// two of them, the second one once landed beside the "Pagar com" label instead
// of beside the first.
test('top-up form: the wallets share one row under their label', async ({ page }) => {
  await signIn(page, freshPhone(), '/vender');
  const made = await page.request.post('/api/listings', {
    data: {
      title: 'Cadeira de escritório',
      category: 'casa',
      priceCents: 1_200_00,
      description: 'Cadeira de escritório em bom estado.',
      shopName: 'Loja Carteira',
    },
  });
  expect(made.status(), await made.text()).toBe(201);
  const { id } = (await made.json()) as { id: string };
  expect((await page.request.delete(`/api/listings/${id}`)).ok()).toBe(true);

  await page.goto('/vender');
  await page.getByRole('button', { name: 'Carregar conta' }).click();

  const group = page.getByRole('group', { name: 'Pagar com' });
  await expect(group).toBeVisible();
  const mpesa = group.locator('label', { hasText: 'M-Pesa' });
  const emola = group.locator('label', { hasText: 'e-Mola' });
  await expect(mpesa).toBeVisible();
  await expect(emola).toBeVisible();

  const legend = await group.locator('legend').boundingBox();
  const a = await mpesa.boundingBox();
  const b = await emola.boundingBox();
  if (!legend || !a || !b) throw new Error('the payment choices have no box');
  expect(Math.abs(a.y - b.y), 'both wallets on the same row').toBeLessThan(2);
  expect(a.y, 'the row sits under the label').toBeGreaterThanOrEqual(legend.y + legend.height - 1);
  expect(b.x, 'e-Mola to the right of M-Pesa').toBeGreaterThan(a.x + a.width - 1);

  // Choosing the other wallet is what the form then sends.
  await emola.click();
  await expect(group.getByRole('radio', { name: 'e-Mola' })).toBeChecked();
});
