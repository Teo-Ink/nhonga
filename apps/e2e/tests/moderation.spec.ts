import { expect, test } from '@playwright/test';
import { freshPhone, signIn } from './helpers';

// AI-09: a listing the checks find risky is hidden until the team looks. The
// test API has no AI and no photo check, so the word rules decide here: a
// betting brand in the title holds the listing.
test('a risky listing waits for review and the seller is told', async ({ page }) => {
  const title = `Apostas 1xBet bónus ${Date.now() % 100000}`;
  await signIn(page, freshPhone(), '/vender/novo');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('textbox', { name: 'Título do anúncio' }).fill(title);
  await page.getByRole('combobox', { name: 'Categoria' }).selectOption({ label: 'Serviços' });
  await page.getByRole('textbox', { name: 'Descrição' }).fill('Registe-se e ganhe.');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('textbox', { name: 'Preço (MT)' }).fill('100');
  await page.getByRole('combobox', { name: 'Província' }).selectOption({ label: 'Tete' });
  await page.getByRole('combobox', { name: 'Distrito ou cidade' }).selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Continuar' }).click();
  const shop = page.getByRole('textbox', { name: /Nome da sua loja/ });
  await expect(shop.or(page.getByText(/A publicar como/))).toBeVisible();
  if (await shop.isVisible()) await shop.fill('Loja Moderação E2E');
  await page.getByRole('button', { name: /Publicar/ }).click();

  await expect(page.getByRole('heading', { name: 'O seu anúncio está em revisão' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Partilhar no WhatsApp' })).toHaveCount(0);
  // Nobody can find it while it waits.
  await page.goto(`/pesquisa?q=${encodeURIComponent(title)}`);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('a[href^="/produto/"]', { hasText: title })).toHaveCount(0);
});
