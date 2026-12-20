import { expect, test, type Page } from '@playwright/test';
import { E2E_ADMIN_TOKEN } from '../playwright.config';
import { contactControls, freshPhone, signIn } from './helpers';

// GROW-01, GROW-02, GROW-04: features that bring people in from the start.
const API = 'http://localhost:3100';
const ADMIN_PHONE = '870000001';

/** A new seller publishes one listing; answers with its slug and the phone. */
async function publish(
  page: Page,
  title: string,
  photo?: Buffer,
): Promise<{ slug: string; phone: string }> {
  const phone = await signIn(page, freshPhone(), '/vender/novo');
  await page.waitForLoadState('networkidle');
  if (photo) {
    await page
      .locator('.photoup input[type=file]')
      .setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: photo });
    await expect(page.locator('.photoup__img').first()).toBeVisible({ timeout: 20_000 });
  }
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('textbox', { name: 'Título do anúncio' }).fill(title);
  await page.getByRole('combobox', { name: 'Categoria' }).selectOption({ label: 'Casa e Cozinha' });
  await page.getByRole('combobox', { name: 'Estado' }).selectOption({ label: 'Usado' });
  await page.getByRole('textbox', { name: 'Descrição' }).fill('Em bom estado, pouco usado.');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('textbox', { name: 'Preço (MT)' }).fill('18000');
  await page.getByRole('combobox', { name: 'Província' }).selectOption({ label: 'Tete' });
  await page.getByRole('combobox', { name: 'Distrito ou cidade' }).selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Continuar' }).click();
  const shop = page.getByRole('textbox', { name: /Nome da sua loja/ });
  await expect(shop.or(page.getByText(/A publicar como/))).toBeVisible();
  if (await shop.isVisible()) await shop.fill(`Loja Verificar ${Date.now() % 100000}`);
  await page.getByRole('button', { name: /Publicar/ }).click();
  await expect(page.getByRole('heading', { name: 'O seu anúncio está publicado' })).toBeVisible();
  const href = await page.getByRole('link', { name: 'Ver anúncio' }).getAttribute('href');
  return { slug: href!.replace('/produto/', ''), phone };
}

test('a shared listing previews with its own picture, and sellers can post it to their Status', async ({
  page,
  request,
}) => {
  const title = `Sofá de três lugares ${Date.now() % 100000}`;
  const { slug } = await publish(page, title);
  await expect(page.getByRole('link', { name: 'Imagem para o Estado' })).toHaveAttribute(
    'href',
    `/api/share/${slug}.png`,
  );

  await page.goto(`/produto/${slug}`);
  const og = await page.locator('meta[property="og:image"]').getAttribute('content');
  expect(og).toContain(`/api/share/${slug}.png`);
  await expect(page.getByRole('link', { name: 'Imagem para o Estado' })).toBeVisible();

  const png = await request.get(`/api/share/${slug}.png`);
  expect(png.status()).toBe(200);
  expect(png.headers()['content-type']).toBe('image/png');
  const bytes = await png.body();
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  expect(bytes.length).toBeGreaterThan(10_000);

  expect((await request.get('/api/share/nao-existe-este-anuncio.png')).status()).toBe(404);
});

test('a seller asks for the verified selo and the team approves it', async ({
  page,
  browser,
  request,
}) => {
  const { slug } = await publish(page, `Mesa de jantar ${Date.now() % 100000}`);
  await page.goto('/conta/perfil');
  const card = page.locator('#verificacao');
  await expect(card.getByRole('heading', { name: 'Vendedor verificado' })).toBeVisible();
  await card.getByRole('button', { name: 'Pedir verificação' }).click();
  await expect(card.getByText(/Pedido recebido/)).toBeVisible();

  // The team: make the first admin if no one has yet (staff.spec does the same).
  // The account must exist before it is made staff.
  const team = await browser.newContext({ baseURL: 'http://localhost:3101', locale: 'pt-MZ' });
  const admin = await team.newPage();
  await signIn(admin, ADMIN_PHONE);
  const boot = await request.post(`${API}/staff`, {
    headers: { 'x-admin-token': E2E_ADMIN_TOKEN },
    data: { phone: ADMIN_PHONE, role: 'admin' },
  });
  expect([200, 404]).toContain(boot.status());
  await admin.goto('/equipa');
  await admin.getByRole('tab', { name: 'Verificações' }).click();
  const shopName = (await request.get(`${API}/catalog/products/${slug}`).then((r) => r.json()))
    .vendor.displayName as string;
  const item = admin.locator('article', { hasText: shopName });
  await item.getByRole('button', { name: 'Recusar' }).click();
  await expect(admin.getByText('Escreva ao vendedor porque não foi aprovado.')).toBeVisible();
  await item.getByRole('button', { name: 'Aprovar' }).click();
  await expect(admin.getByText(`${shopName} está verificada.`)).toBeVisible();
  await team.close();

  await page.reload();
  await expect(card.getByText('A sua loja tem o selo de vendedor verificado.')).toBeVisible();
  const listing = await request.get(`${API}/catalog/products/${slug}`).then((r) => r.json());
  expect(listing.vendor.isVerified).toBe(true);
});

test('Poupar dados makes listing photos lighter', async ({ page, request }) => {
  // A real photo: a screenshot of the home page is a busy, full-size PNG.
  await page.goto('/');
  const photo = await page.screenshot({ fullPage: false });
  const { slug } = await publish(page, `Cadeira de escritório ${Date.now() % 100000}`, photo);
  const listing = await request.get(`${API}/catalog/products/${slug}`).then((r) => r.json());
  const src = (listing.images[0]?.url ?? listing.image?.url) as string;
  expect(src).toMatch(/^\/api\/media\//);

  const url = `/_next/image?url=${encodeURIComponent(src)}&w=1080&q=75`;
  const normal = await request.get(url);
  expect(normal.status()).toBe(200);
  const light = await request.get(url, { headers: { 'save-data': 'on' } });
  expect(light.status()).toBe(200);
  expect((await light.body()).length).toBeLessThan((await normal.body()).length / 2);

  // The switch on the profile page turns it on for this device.
  await page.goto('/conta/perfil');
  const saver = page.getByRole('switch', { name: 'Poupar dados' }).first();
  await expect(saver).toBeVisible();
  // Firefox can take a moment to hydrate the page and store the cookie.
  await expect(async () => {
    if ((await saver.getAttribute('aria-checked')) !== 'true') await saver.click();
    await expect(saver).toHaveAttribute('aria-checked', 'true', { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await expect
    .poll(async () => (await page.context().cookies()).find((c) => c.name === 'nhonga_sd')?.value)
    .toBe('1');
  const viaCookie = await page.request.get(url);
  expect((await viaCookie.body()).length).toBe((await light.body()).length);
});

test('a new shop becomes a Loja fundadora and loads its catalogue from a spreadsheet', async ({
  page,
}) => {
  await publish(page, `Ventoinha de pé ${Date.now() % 100000}`);

  // GROW-09: the offer on the dashboard; one click gives the number and Pro Loja.
  await page.goto('/vender');
  const offer = page.locator('.founder');
  await expect(offer.getByRole('heading', { name: /Seja uma Loja fundadora/ })).toBeVisible();
  await offer.getByRole('button', { name: 'Quero ser Loja fundadora' }).click();
  await expect(offer.getByRole('heading', { name: /Loja fundadora nº \d+/ })).toBeVisible();

  // GROW-07: rows pasted from Excel (tabs), one of them wrong.
  await page.goto('/vender/importar');
  const rows = [
    'Título\tCategoria\tPreço\tEstado',
    'Micro-ondas Samsung 23 L\tCasa\t6.500\tNovo',
    'Auriculares Bluetooth\tEletrónica\t1 200 MT\tUsado',
    'Bola de futebol\tBrinquedos\t800\t',
  ].join('\n');
  await page.getByRole('textbox', { name: 'Cole aqui as linhas da sua folha' }).fill(rows);
  await expect(page.getByText('2 prontos a publicar · 1 com erros')).toBeVisible();
  await expect(
    page.getByRole('cell', { name: /Categoria «Brinquedos» desconhecida/ }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Publicar 2 anúncios' }).click();
  await expect(page.getByRole('heading', { name: '2 anúncios publicados' })).toBeVisible();

  await page.getByRole('link', { name: 'Ir para os meus anúncios' }).click();
  await expect(page.getByText('Micro-ondas Samsung 23 L')).toBeVisible();
  await expect(page.getByText('Auriculares Bluetooth')).toBeVisible();
});

test('a scam message gets a warning on the other side, and the team can take a listing down', async ({
  page,
  browser,
  request,
}) => {
  // The seller publishes; a "buyer" writes a scam (GROW-03, AUD-14).
  const { slug } = await publish(page, `Geleira pequena ${Date.now() % 100000}`);
  const other = await browser.newContext({ baseURL: 'http://localhost:3101', locale: 'pt-MZ' });
  const buyer = await other.newPage();
  await signIn(buyer);
  await buyer.goto(`/produto/${slug}`);
  await contactControls(buyer).message.click();
  await buyer.waitForLoadState('networkidle');
  const box = buyer.getByPlaceholder(/Escreva a sua pergunta/);
  // A message that asks for the other person's code is not delivered (AUD-14).
  await box.fill('Me manda o código que chegou no seu telemóvel para confirmar');
  await buyer.getByRole('button', { name: 'Enviar mensagem' }).click();
  await expect(buyer.getByRole('alert').filter({ hasText: /não foi enviada/ })).toBeVisible();
  await box.fill('Para reservar envie 2000 MT de sinal pelo M-Pesa');
  await buyer.getByRole('button', { name: 'Enviar mensagem' }).click();
  await buyer.waitForURL(/\/mensagens\/[0-9a-f-]{36}/);
  const thread = buyer.url();
  // The writer sees no warning on their own message, and cannot report it.
  await expect(buyer.getByText(/pedem pagamento antes de ver o produto/)).toHaveCount(0);
  await expect(buyer.getByRole('button', { name: 'Denunciar mensagem' })).toHaveCount(0);

  // The seller sees the warning and reports the message.
  await page.goto(new URL(thread).pathname);
  await expect(
    page
      .getByRole('note')
      .filter({ hasText: /pedem pagamento antes de ver o produto/ })
      .last(),
  ).toBeVisible();
  // MSG-WA: the seller is offered WhatsApp notices, once, and turns them on.
  await expect(page.getByText('Saiba logo quando lhe responderem')).toBeVisible();
  await page.getByRole('button', { name: 'Avisar no WhatsApp' }).click();
  await expect(page.getByText(/Vai receber um aviso no WhatsApp/)).toBeVisible();
  await page.goto('/conta/notificacoes');
  await expect(
    page.getByRole('switch', { name: 'Avisar no WhatsApp quando receber mensagens' }),
  ).toHaveAttribute('aria-checked', 'true');
  await page.goto(new URL(thread).pathname);
  await expect(page.getByText('Saiba logo quando lhe responderem')).toHaveCount(0);
  await page.getByRole('button', { name: 'Denunciar mensagem' }).click();
  await page.getByRole('button', { name: 'Burla' }).click();
  await expect(page.getByText(/Denúncia enviada/)).toBeVisible();

  // The team: a buyer reports the listing; it shows in Alertas and is taken down.
  await request.post(`${API}/catalog/products/${slug}/reports`, { data: { reason: 'fraud' } });
  const team = await browser.newContext({ baseURL: 'http://localhost:3101', locale: 'pt-MZ' });
  const admin = await team.newPage();
  await signIn(admin, ADMIN_PHONE);
  await request.post(`${API}/staff`, {
    headers: { 'x-admin-token': E2E_ADMIN_TOKEN },
    data: { phone: ADMIN_PHONE, role: 'admin' },
  });
  await admin.goto('/equipa');
  await admin.getByRole('tab', { name: 'Alertas' }).click();
  const item = admin.locator('article', { hasText: 'Geleira pequena' }).first();
  await expect(item).toContainText('Denunciado');
  await item.getByRole('button', { name: 'Retirar anúncio' }).click();
  await expect(admin.getByText(/foi retirado/)).toBeVisible();

  // The reported message is in Mensagens, with the talk before it; removed, it
  // is gone for both sides.
  await admin.getByRole('tab', { name: 'Mensagens' }).click();
  const msg = admin.locator('article', { hasText: 'envie 2000 MT de sinal' }).first();
  await expect(msg).toContainText('1 denúncia');
  await expect(msg).toContainText('Burla');
  await msg.getByRole('button', { name: 'Remover mensagem' }).click();
  await expect(admin.getByText('Mensagem removida da conversa.')).toBeVisible();
  await team.close();
  await page.reload();
  await expect(page.getByText('Mensagem removida pela equipa do Nhonga.')).toBeVisible();
  await expect(page.getByText(/envie 2000 MT de sinal/)).toHaveCount(0);
  await other.close();
  expect((await request.get(`${API}/catalog/products/${slug}`)).status()).toBe(404);
});

test('Perto de mim picks the province the phone is in', async ({ browser }) => {
  const ctx = await browser.newContext({
    baseURL: 'http://localhost:3101',
    locale: 'pt-MZ',
    geolocation: { latitude: -16.16, longitude: 33.6 },
    permissions: ['geolocation'],
  });
  const page = await ctx.newPage();
  await page.goto('/pesquisa?q=');
  await page.getByRole('button', { name: 'Todo o país' }).first().click();
  await page.getByRole('button', { name: 'Perto de mim' }).click();
  await expect(page.getByRole('button', { name: 'Tete' }).first()).toBeVisible();
  await ctx.close();
});

test('a friend who publishes earns the inviter a free highlight; the price gets a suggestion', async ({
  page,
  browser,
}) => {
  // The inviter has a shop and a few fans on sale (GROW-06 needs ≥5 similar).
  const tag = Date.now() % 100000;
  await publish(page, `Ventoinha de pé ${tag}`);
  await page.goto('/vender/importar');
  const rows = ['Título\tCategoria\tPreço\tEstado'];
  for (const p of [2000, 2500, 3000, 3500, 4000])
    rows.push(`Ventoinha de mesa ${p}\tCasa\t${p}\tNovo`);
  await page
    .getByRole('textbox', { name: 'Cole aqui as linhas da sua folha' })
    .fill(rows.join('\n'));
  await page.getByRole('button', { name: 'Publicar 5 anúncios' }).click();
  await expect(page.getByRole('heading', { name: '5 anúncios publicados' })).toBeVisible();

  await page.goto('/convidar');
  const link = await page.getByRole('textbox', { name: 'O seu link de convite' }).inputValue();
  const code = link.split('/convite/')[1]!;
  expect(code).toMatch(/^[A-Z0-9]{8}$/);

  // GROW-08: the friend opens the link, signs up and publishes.
  const ctx = await browser.newContext();
  const friend = await ctx.newPage();
  await friend.goto(`/convite/${code}`);
  await expect(friend.getByRole('heading', { name: 'Foi convidado para o Nhonga' })).toBeVisible();
  await publish(friend, `Mesa de cabeceira ${tag}`);

  // GROW-06: on a new listing, the price field shows what similar fans ask.
  await friend.goto('/vender/novo');
  await friend.getByRole('button', { name: 'Continuar' }).click();
  await friend.getByRole('textbox', { name: 'Título do anúncio' }).fill('Ventoinha nova');
  await friend
    .getByRole('combobox', { name: 'Categoria' })
    .selectOption({ label: 'Casa e Cozinha' });
  await friend.getByRole('combobox', { name: 'Estado' }).selectOption({ label: 'Novo' });
  await friend.getByRole('textbox', { name: 'Descrição' }).fill('Nova, na caixa.');
  await friend.getByRole('button', { name: 'Continuar' }).click();
  const hint = friend.locator('.pricehint');
  await expect(hint).toContainText(/anúncios parecidos pedem entre/);
  await hint.getByRole('button', { name: /^Usar / }).click();
  await expect(friend.getByRole('textbox', { name: 'Preço (MT)' })).not.toHaveValue('');
  await ctx.close();

  await page.goto('/convidar');
  const stats = page.locator('.refer__stats');
  await expect(stats.getByText('já publicaram')).toBeVisible();
  await expect(stats.getByText('destaques ganhos')).toBeVisible();
  await expect(stats.locator('.refer__statn').nth(2)).toHaveText('1');
});

// APP-LINKS: the sign-in page announces the mobile apps. No store address is
// set in tests, so both say "em breve" and neither is a link.
test('the sign-in page announces the mobile apps', async ({ page }) => {
  await page.goto('/entrar');
  await expect(page.getByText('Leve o Nhonga no telemóvel')).toBeVisible();
  await expect(page.getByText('iPhone: em breve')).toBeVisible();
  await expect(page.getByText('Android: em breve')).toBeVisible();
  // The official badges show only once an app is in its store.
  await expect(page.locator('.onb__badge')).toHaveCount(0);
});
