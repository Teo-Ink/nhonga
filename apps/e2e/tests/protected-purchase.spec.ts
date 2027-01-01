import AxeBuilder from '@axe-core/playwright';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { E2E_ADMIN_TOKEN } from '../playwright.config';
import { freshPhone, signIn } from './helpers';

const API = 'http://localhost:3100';
const ADMIN_PHONE = '870000001';

// BUY-01: a relative in another province receives what somebody else paid for,
// and the seller is paid only after that; then a dispute the team settles.
const PNG = {
  name: 'foto.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  ),
};

async function person(browser: Browser, phone?: string): Promise<Page> {
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3101', locale: 'pt-MZ' });
  const page = await ctx.newPage();
  if (phone) await signIn(page, phone);
  return page;
}
const accessible = async (page: Page, part: string): Promise<void> =>
  expect((await new AxeBuilder({ page }).include(part).analyze()).violations).toEqual([]);

/** A verified shop with one phone for sale, and the protection turned on. */
async function listing(browser: Browser, admin: Page, title: string) {
  const seller = await person(browser, freshPhone());
  const districts = (await (await seller.request.get('/api/districts')).json()) as
    Array<{ id: string; province: string }> | { items: Array<{ id: string; province: string }> };
  const place = (Array.isArray(districts) ? districts : districts.items)[0]!;
  const shopName = `Loja ${title}`;
  const made = await seller.request.post('/api/listings', {
    data: { title, category: 'telemoveis', priceCents: 150_000, shopName, districtId: place.id },
  });
  expect(made.ok(), await made.text()).toBe(true);
  const { slug } = (await made.json()) as { slug: string };
  const shop = shopName.toLowerCase().replace(/ /g, '-');

  await seller.goto(`/produto/${slug}`);
  // Before the seller turns it on, the listing is a private deal like any other.
  await expect(seller.getByText('Encontro seguro')).toBeVisible();
  await expect(seller.getByText('Pagamento guardado pelo Nhonga')).toHaveCount(0);
  await expect(seller.getByText('Só para lojas verificadas.')).toBeVisible();
  const ok = await admin.request.post(`/api/staff/verification/${shop}`, {
    data: { approve: true },
  });
  expect(ok.ok(), await ok.text()).toBe(true);
  await seller.reload();
  await seller.getByLabel('Envio na sua província (MT)').fill('0');
  await seller.getByLabel('Envio para outra província (MT)').fill('300');
  await seller.getByRole('button', { name: 'Activar neste anúncio' }).click();
  await expect(seller.getByText('já pode comprar com proteção')).toBeVisible();
  await accessible(seller, '.protect');
  return { seller, slug, province: place.province };
}

test('a relative receives it, the seller is paid, and a dispute goes to the team', async ({
  page: admin,
  request,
  browser,
}) => {
  test.slow();
  await signIn(admin, ADMIN_PHONE);
  await request.post(`${API}/staff`, {
    headers: { 'x-admin-token': E2E_ADMIN_TOKEN },
    data: { phone: ADMIN_PHONE, role: 'admin' },
  });
  const title = `Telemovel ${Date.now()}`;
  const { seller, slug, province } = await listing(browser, admin, title);

  // The buyer is somewhere else, and an aunt receives it.
  const buyer = await person(browser, freshPhone());
  await buyer.goto(`/produto/${slug}`);
  // BUY-06: the advice for a private deal gives way to what paying through Nhonga gives.
  await expect(buyer.getByText('Pagamento guardado pelo Nhonga')).toBeVisible();
  await expect(buyer.getByText('Encontro seguro')).toHaveCount(0);
  await expect(buyer.getByText(/por fora do Nhonga, a compra não fica protegida/)).toBeVisible();
  await expect(buyer.getByText('não é obrigatório, mas é mais seguro')).toBeVisible();
  await buyer.getByRole('button', { name: 'Comprar com proteção' }).click();
  const away = buyer
    .getByLabel('Província onde recebe')
    .locator(`option:not([value="${province}"])`);
  await buyer
    .getByLabel('Província onde recebe')
    .selectOption((await away.nth(1).getAttribute('value'))!);
  await buyer.getByLabel('Bairro, rua ou ponto de recolha').fill('Terminal da Junta');
  await buyer.getByLabel('Outra pessoa vai receber por mim').check();
  await buyer.getByLabel('Nome de quem recebe').fill('Tia Amélia');
  await buyer.getByLabel('Telemóvel de quem recebe').fill('84 111 2222');
  await expect(buyer.locator('.protect__total')).toContainText(/1.?800/);
  await accessible(buyer, '.protect');
  await buyer.getByRole('button', { name: 'Continuar' }).click();
  await buyer.waitForURL(/\/compras\//);
  const url = buyer.url();
  await buyer.getByRole('button', { name: /^Pagar .*\(a fingir\)/ }).click();
  await expect(buyer.getByRole('status')).toContainText('Pago.');
  const share = await buyer
    .getByRole('link', { name: 'Enviar link por WhatsApp' })
    .getAttribute('href');
  const link = /https?:\/\/\S+\/receber\/[\w-]+/.exec(decodeURIComponent(share!))![0];
  await accessible(buyer, '.purchase');

  // The seller finds it in the shop panel, and sends it with the carrier's name.
  await seller.goto('/compras');
  await seller.getByRole('link', { name: title }).click();
  await expect(seller.getByText(/Tia Amélia, \+258841112222/)).toBeVisible();
  await expect(seller.getByRole('button', { name: 'Já enviei' })).toBeDisabled();
  await seller.getByLabel('Nome e contacto do portador').fill('Sr. João, 84 000 0000');
  await seller.getByLabel(/Fotografias do produto/).setInputFiles(PNG);
  await accessible(seller, '.purchase');
  await seller.getByRole('button', { name: 'Já enviei' }).click();
  await expect(seller.getByRole('status')).toContainText('Enviado.');

  // The aunt has no account: the link, a photo, one tap.
  const aunt = await person(browser);
  await aunt.goto(link);
  await expect(aunt.getByText('Sr. João, 84 000 0000')).toBeVisible();
  expect(await aunt.content()).not.toMatch(/1.?800|150000/);
  await aunt.getByLabel(/Fotografia da encomenda/).setInputFiles(PNG);
  await accessible(aunt, '.purchase');
  await aunt.getByRole('button', { name: 'Já recebi' }).click();
  await expect(aunt.getByText('A entrega ficou registada')).toBeVisible();
  // The proof is private: not even with its address.
  const src = await aunt.locator('.proof__list img').first().getAttribute('src');
  expect((await aunt.request.get(src!)).ok()).toBe(true);
  const stranger = await person(browser, freshPhone());
  const photoId = src!.split('/').at(-1);
  expect(
    (
      await stranger.request.get(`/api/purchases/${url.split('/').at(-1)}/photos/${photoId}`)
    ).status(),
  ).toBe(404);

  await buyer.reload();
  await expect(buyer.getByText('Recebido por Tia Amélia.')).toBeVisible();
  await buyer.getByRole('button', { name: 'Há um problema' }).click();
  await buyer.getByLabel('O que aconteceu?').selectOption('broken');
  await buyer.getByLabel('Conte o que aconteceu').fill('O ecrã chegou partido.');
  await buyer.getByLabel(/Fotografias do problema/).setInputFiles(PNG);
  await buyer.getByRole('button', { name: 'Abrir disputa' }).click();
  await expect(buyer.getByRole('status')).toContainText('Em disputa.');

  await seller.reload();
  await seller.getByLabel('A sua versão').fill('Saiu daqui em bom estado.');
  await seller.getByRole('button', { name: 'Enviar resposta' }).click();
  await expect(seller.getByText('Saiu daqui em bom estado.')).toBeVisible();

  await admin.goto('/equipa');
  await admin.getByRole('tab', { name: 'Disputas' }).click();
  const card = admin.locator('.staff__item', { hasText: title });
  await expect(card).toContainText('Avariado ou partido');
  await expect(card.locator('> .proof__list img')).toHaveCount(3);
  // AUD-76: the listing as it was sold, one click away.
  await card.getByText('O anúncio no dia da compra').click();
  await expect(card.getByAltText('Fotografia do anúncio').first()).toBeVisible();
  // BUY-02: it goes back first, and the seller pays the carrier.
  await card.getByRole('button', { name: 'Pedir a devolução do produto' }).click();
  await expect(card).toContainText('O comprador ainda não registou o envio');
  await expect(card).toContainText('Prazo deste passo');
  await buyer.reload();
  await expect(buyer.getByRole('status')).toContainText('O vendedor paga esse envio');
  await expect(buyer.getByRole('status')).toContainText('Prazo:');
  // AUD-78: the buyer shows the product left their hands, with a photo.
  await expect(buyer.getByRole('button', { name: 'Registar o envio' })).toBeDisabled();
  await buyer.getByLabel('Portador e contacto (opcional)').fill('Portador Nagi');
  await buyer.getByLabel(/Fotografia do envio/).setInputFiles(PNG);
  await buyer.getByRole('button', { name: 'Registar o envio' }).click();
  await expect(buyer.getByRole('status')).toContainText('Registou o envio');
  await expect(buyer.getByText('Devolução enviada por:')).toBeVisible();
  await seller.reload();
  await expect(seller.getByRole('status')).toContainText('pague o portador');
  await expect(seller.getByRole('status')).toContainText('entregou o produto ao portador');
  await seller.getByRole('button', { name: 'Já tenho o produto de volta' }).click();
  await expect(seller.getByRole('status')).toContainText('já tem o produto de volta');
  await admin.reload();
  await admin.getByRole('tab', { name: 'Disputas' }).click();
  await expect(card).toContainText('O vendedor tem o produto desde');

  await card.getByLabel(/Decisão e motivo/).fill('Desconto pelo ecrã partido.');
  await card.getByLabel(/devolver só uma parte/).fill('500');
  await card.getByRole('button', { name: 'Devolver esta parte' }).click();
  await accessible(admin, '.staff__panel');
  await card.getByRole('button', { name: 'Sim, decidir' }).click();
  await expect(admin.getByText(/Disputa C-\d{4}-\w+ decidida/)).toBeVisible();

  // 1.800 paid: 500 back, 100 commission (10% of the 1.000 left), 1.200 to the seller.
  await seller.reload();
  await expect(seller.locator('.purchase')).toContainText(/Recebe 1.?200/);
  await buyer.reload();
  await expect(buyer.locator('.purchase')).toContainText(/Devolvido ao comprador: 500/);
  await expect(buyer.locator('.purchase')).toContainText('Desconto pelo ecrã partido.');
});
