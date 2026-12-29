import { expect, test } from '@playwright/test';

// BUY-01: what paying through Nhonga guarantees is explained where people look
// for it. The e2e API runs with PROTECTED_PURCHASE=simulated.
test('the safety page and the help explain the money-back guarantee', async ({ page }) => {
  await page.goto('/seguranca');
  await expect(
    page.getByRole('heading', { name: 'Pague pelo Nhonga e tenha garantia' }),
  ).toBeVisible();
  await expect(
    page.getByText('Tem 3 dias depois da entrega para ver e testar o produto, ou 5 dias'),
  ).toBeVisible();
  await expect(
    page.getByText(
      'Telemóveis, Perfumes e Beleza, Moda e Eletrónica, em lojas verificadas, até 15.000 MT',
    ),
  ).toBeVisible();

  await expect(page.getByText('se carregar em «Está tudo bem»')).toBeVisible();

  await page.goto('/ajuda');
  await page.getByText('Como comprar em segurança?').click();
  await expect(page.getByText('o dinheiro fica guardado até receber o produto')).toBeVisible();
});
