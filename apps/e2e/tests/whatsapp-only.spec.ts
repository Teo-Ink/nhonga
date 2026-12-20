import { expect, test } from '@playwright/test';

// AUTH-13: without an SMS contract the API offers WhatsApp only, and the
// sign-in page then shows no "receive by SMS" button.
test('sign-in offers no SMS button when only WhatsApp is available', async ({ page }) => {
  await page.route('**/api/auth/channels', (r) =>
    r.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ channels: ['whatsapp'] }),
    }),
  );
  await page.goto('/entrar');
  await expect(page.getByRole('button', { name: /Receber código no WhatsApp/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /SMS/ })).toHaveCount(0);
});

test('sign-in keeps the SMS button when both channels are available', async ({ page }) => {
  await page.route('**/api/auth/channels', (r) =>
    r.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ channels: ['whatsapp', 'sms'] }),
    }),
  );
  await page.goto('/entrar');
  await expect(page.getByRole('button', { name: /SMS/ })).toBeVisible();
});
