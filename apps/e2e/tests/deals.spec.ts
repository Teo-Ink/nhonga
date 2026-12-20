import { expect, test, type Page } from '@playwright/test';
import { freshPhone, signIn } from './helpers';

// AI-08: price offers and Visibilidade IA, through the real test API.
const LISTING = '/produto/nissan-almera-2013';

async function openOffer(page: Page) {
  await page.getByRole('button', { name: 'Quanto quer pagar?' }).click();
  return page.getByRole('textbox', { name: 'Quanto quer pagar (MT)' });
}

test('a buyer proposes a lower price and sees it waiting', async ({ page }) => {
  await signIn(page, freshPhone(), LISTING);
  const amount = await openOffer(page);
  await amount.fill('999999999');
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await expect(page.locator('.offerbox__error')).toHaveText(/mais baixa do que o preço/);
  await amount.fill('1 000');
  await page.getByRole('textbox', { name: /Nota para o anunciante/ }).fill('Posso pagar já');
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await expect(page.locator('.offerbox__status')).toHaveText(
    'Propôs 1.000 MT. A aguardar resposta do anunciante.',
  );
  // One waiting offer per listing: no second button until the seller answers.
  await expect(page.getByRole('button', { name: 'Quanto quer pagar?' })).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.offerbox__status')).toContainText('Propôs 1.000 MT');
});

test('a signed-out buyer is sent to sign in', async ({ page }) => {
  await page.goto(LISTING);
  const amount = await openOffer(page);
  await amount.fill('1000');
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await page.waitForURL(/\/entrar\?next=/);
});

test('the seller answers an offer with a price', async ({ page }) => {
  // The seller side is stubbed: the round trip itself is covered by the API tests.
  const offer = {
    id: '00000000-0000-4000-8000-0000000000aa',
    status: 'pending',
    offerCents: 250_000,
    listPriceCents: 300_000,
    counterCents: null,
    privatePriceCents: null,
    privateUntil: null,
    createdAt: new Date().toISOString(),
    note: 'Para 3 noites',
    buyerName: 'Ana',
    product: { slug: 'casa-bilene', title: 'Casa no Bilene' },
  };
  let answer: unknown = null;
  await page.route('**/api/deals/offers/incoming', (r) =>
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: [offer] }) }),
  );
  await page.route('**/api/deals/ai-status', (r) =>
    r.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        used: 30,
        limit: 30,
        unlimited: false,
        via: null,
        until: null,
        priceCents: 20_000,
      }),
    }),
  );
  await page.route('**/respond', async (r) => {
    answer = r.request().postDataJSON();
    await r.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        ...offer,
        status: 'countered',
        counterCents: 280_000,
        privatePriceCents: 280_000,
        privateUntil: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      }),
    });
  });
  await page.goto('/vender/propostas');
  await expect(page.locator('.aistatus')).toContainText('apareceu 30 de 30 vezes');
  await expect(page.locator('.aistatus')).toContainText('Não volta a aparecer lá');
  await expect(
    page.getByRole('link', { name: 'Aparecer sem limite por 200 MT/mês' }),
  ).toHaveAttribute('href', '/vender/planos#visibilidade-ia');
  const item = page.locator('.offers__item');
  await expect(item).toContainText('Ana propõe 2.500 MT (preço 3.000 MT)');
  await expect(item).toContainText('«Para 3 noites»');
  await item.getByRole('button', { name: 'Responder com o meu preço' }).click();
  await item.getByRole('textbox', { name: 'O seu preço (MT)' }).fill('2 800');
  await item.getByRole('button', { name: 'Enviar o meu preço' }).click();
  await expect(item.locator('.offers__status')).toContainText('Respondeu com 2.800 MT');
  expect(answer).toEqual({ action: 'counter', counterCents: 280_000 });
});

test('Visibilidade IA is on the plans page and asks to start now', async ({ page }) => {
  await page.goto('/vender/planos#visibilidade-ia');
  const card = page.locator('[data-plan="ia_visivel"]');
  await expect(card).toContainText('Visibilidade IA');
  await expect(card).toContainText('200 MT');
  await card.getByRole('button', { name: /Activar Visibilidade IA/ }).click();
  await expect(card.getByRole('status')).toContainText(/Assinale a caixa/);
  await expect(page.locator('[data-plan="pro_basico"]')).toContainText('Modo IA sem limite');
});

test('the "start now" box reaches the server when buying a plan', async ({ page }) => {
  // A signed-in user without a shop: with the box ticked the server answers
  // about the shop, not about the box (the site used to drop the box).
  await signIn(page, freshPhone(), '/vender/planos');
  const loja = page.locator('[data-plan="pro_loja"]');
  await loja.getByRole('checkbox', { name: /comece já/ }).check();
  await loja.getByRole('button', { name: /Assinar Pro Loja/ }).click();
  await expect(loja.getByRole('status')).not.toContainText(/Confirme que quer/);
  await expect(loja.getByRole('status')).toContainText(/loja/i);
});
