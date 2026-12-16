import { expect, test } from '@playwright/test';

// PRO-01: the plans page sells four levels with prices read from the API.
test.describe('Nhonga Pro plans page', () => {
  test('shows the free level and the three paid plans with their prices', async ({ page }) => {
    await page.goto('/vender/planos');
    const card = (code: string) => page.locator(`[data-plan="${code}"]`);
    await expect(card('pro_basico')).toContainText('Pro Básico');
    await expect(card('pro_basico')).toContainText(/500 MT/);
    await expect(card('pro_basico')).toContainText('50 anúncios activos');
    await expect(card('pro_loja')).toContainText(/1.500 MT/);
    await expect(card('pro_loja')).toContainText('Anúncios ilimitados');
    await expect(card('pro_stand')).toContainText(/3.500 MT/);
    await expect(card('pro_stand')).toContainText('Viaturas e Imóveis sem limite');
    await expect(page.getByText('10 anúncios activos')).toBeVisible();
    await expect(page.getByText(/IVA incluído/)).toBeVisible();
  });

  test('offers three periods and sends a signed-out seller to sign in', async ({ page }) => {
    await page.goto('/vender/planos');
    const loja = page.locator('[data-plan="pro_loja"]');
    await expect(loja.locator('option')).toHaveCount(3);
    await expect(loja.locator('option').nth(2)).toContainText(/15.000 MT/);
    // LEGAL-01: the plan starts at once, so the buyer has to ask for that first.
    await loja.getByRole('button', { name: /Assinar Pro Loja/ }).click();
    await expect(loja.getByRole('status')).toContainText(/Assinale a caixa/);
    await loja.getByRole('checkbox', { name: /comece já/ }).check();
    await loja.getByRole('button', { name: /Assinar Pro Loja/ }).click();
    await page.waitForURL(/\/entrar/);
  });
});
