import { createHmac } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { E2E_ADMIN_TOKEN } from '../playwright.config';
import { freshPhone, signIn } from './helpers';

// SEC-02: ops routes belong to staff accounts with roles, and what staff do is
// recorded. The first admin is made once with the bootstrap token; from then
// on the token is refused, so later runs find the same admin already there.
const API = 'http://localhost:3100';
const ADMIN_PHONE = '870000001';

test('the console does not exist for people who are not staff', async ({ page }) => {
  await page.goto('/equipa');
  await expect(page.getByText('Inicie sessão para continuar.')).toBeVisible();

  await signIn(page);
  await page.goto('/equipa');
  await expect(page.getByRole('heading', { name: 'Página não encontrada' })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
});

test('an admin answers a complaint, manages the team, and it is all on record', async ({
  page,
  request,
  browser,
}) => {
  await signIn(page, ADMIN_PHONE);
  // First run only: afterwards an admin exists and the token is refused.
  const boot = await request.post(`${API}/staff`, {
    headers: { 'x-admin-token': E2E_ADMIN_TOKEN },
    data: { phone: ADMIN_PHONE, role: 'admin' },
  });
  expect([200, 404]).toContain(boot.status());
  const refused = await request.get(`${API}/complaints/admin`, {
    headers: { 'x-admin-token': E2E_ADMIN_TOKEN },
  });
  expect(refused.status(), 'the shared token is retired once an admin exists').toBe(404);

  // Someone complains (no account needed).
  const filed = await request.post(`${API}/complaints`, {
    data: {
      name: 'Cliente de Teste',
      contact: '+258840000000',
      subject: 'payment',
      body: `Carreguei a carteira e o saldo não apareceu (${Date.now()}).`,
    },
  });
  const { reference } = (await filed.json()) as { reference: string };

  await page.goto('/equipa');
  await expect(page.getByText('Sessão de equipa: Administrador.')).toBeVisible();
  await expect(page.getByRole('tab')).toHaveText([
    'Moderação',
    'Reclamações',
    'Disputas',
    'Alertas',
    'Mensagens',
    'Avaliações',
    'Verificações',
    'Suspender',
    'Pagamentos',
    'Publicidade',
    'Destaques',
    'Equipa',
    'Registo',
  ]);

  // AI-09: the new complaint is in the moderation queue first (no AI in tests).
  const queued = page.locator('article.modcase', { hasText: reference });
  await expect(queued).toBeVisible();
  await expect(queued).toContainText('Reclamação');
  await expect(queued).toContainText('Sem leitura da IA');
  await page.getByRole('tab', { name: 'Reclamações' }).click();

  // Answer the complaint.
  const item = page.locator('article', { hasText: reference });
  await expect(item).toBeVisible();
  await item.getByLabel('Resposta dada à pessoa').fill('Saldo creditado e cliente avisado.');
  await item.getByRole('button', { name: 'Marcar como respondida' }).click();
  await expect(page.getByRole('status').filter({ hasText: reference })).toBeVisible();
  await expect(page.locator('article', { hasText: reference })).toHaveCount(0);

  // Give a colleague the support role. They must have an account first.
  const colleague = freshPhone();
  const theirs = await browser.newContext({ baseURL: 'http://localhost:3101', locale: 'pt-MZ' });
  const theirPage = await theirs.newPage();
  await signIn(theirPage, colleague);

  await page.getByRole('tab', { name: 'Equipa' }).click();
  await page.getByLabel('Telemóvel').fill(colleague);
  await page.getByLabel('Papel').selectOption('support');
  await page.getByRole('button', { name: 'Dar acesso' }).click();
  await expect(page.getByText('Acesso dado.')).toBeVisible();

  // Support sees complaints, verifications and payments, not the team or the record, and
  // cannot refund.
  await theirPage.goto('/equipa');
  await expect(theirPage.getByText('Sessão de equipa: Apoio.')).toBeVisible();
  await expect(theirPage.getByRole('tab')).toHaveText([
    'Moderação',
    'Reclamações',
    'Disputas',
    'Alertas',
    'Mensagens',
    'Avaliações',
    'Verificações',
    'Suspender',
    'Pagamentos',
    'Publicidade',
    'Destaques',
  ]);
  const members = await theirPage.request.get('/api/staff/members');
  expect(members.status()).toBe(404);

  // Take the access away again: the console is gone for them.
  const row = page.locator('.staff__item', { hasText: `+258${colleague}` });
  await row.getByRole('button', { name: 'Retirar acesso' }).click();
  await expect(row.getByText(/Acesso retirado em/)).toBeVisible();
  await theirPage.goto('/equipa');
  await expect(theirPage.getByRole('heading', { name: 'Página não encontrada' })).toBeVisible();
  await theirs.close();

  // The only admin cannot remove themself.
  const me = page.locator('.staff__item', { hasText: `+258${ADMIN_PHONE}` });
  await me.getByRole('button', { name: 'Retirar acesso' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'único administrador' })).toBeVisible();

  // Each area of the console is free of serious accessibility problems.
  // A campaign booked on the site shows in the console with its numbers. It is
  // aimed at one category for one day, so it does not take over the ad slots
  // other tests look at.
  const advertiser = `Loja Teste ${Date.now()}`;
  const booked = await page.request.post('/api/spot', {
    data: {
      advertiserName: advertiser,
      imageUrl: '/ph?t=Campanha',
      clickUrl: 'https://example.com/campanha',
      placement: 'mpu',
      categorySlug: 'eventos',
      days: 1,
      paymentMethod: 'mpesa',
    },
  });
  expect(booked.status()).toBe(201);
  // Booking needs an account: the same request without a session is refused.
  const anonymous = await request.post('http://localhost:3101/api/spot', { data: {} });
  expect(anonymous.status()).toBe(401);
  await page.getByRole('tab', { name: 'Publicidade' }).click();
  const campaign = page.getByRole('row', { name: new RegExp(advertiser) });
  await expect(campaign).toBeVisible();
  await expect(campaign).toContainText('Espaço lateral · eventos');
  await expect(campaign).toContainText('No ar');
  await expect(campaign).toContainText('300,00 MT');

  // Staff can take it off the site: asked once, then it reads as ended, and it
  // is still ended after the list is loaded again.
  await campaign.getByRole('button', { name: `Terminar a campanha de ${advertiser}` }).click();
  await campaign.getByRole('button', { name: 'Sim, terminar' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'foi terminada' })).toBeVisible();
  await expect(campaign).toContainText('Terminada');
  await expect(campaign.getByRole('button')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Destaques' }).click();
  await page.getByRole('tab', { name: 'Publicidade' }).click();
  await expect(campaign).toContainText('Terminada');

  await page.getByRole('tab', { name: 'Destaques' }).click();
  await expect(
    page.getByText('Não há destaques activos.').or(page.getByRole('table')),
  ).toBeVisible();

  for (const name of [
    'Reclamações',
    'Pagamentos',
    'Publicidade',
    'Destaques',
    'Equipa',
    'Registo',
  ]) {
    await page.getByRole('tab', { name }).click();
    await page.waitForLoadState('networkidle');
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    const serious = violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${name}: ${v.id} (${v.impact}) — ${v.nodes[0]?.target.join(' ')}`);
    expect(serious).toEqual([]);
  }

  // All of it is on record.
  await page.getByRole('tab', { name: 'Registo' }).click();
  const log = page.locator('.staff__table tbody');
  await expect(log.getByRole('row', { name: /Complaints\.resolve/ }).first()).toBeVisible();
  await expect(log.getByRole('row', { name: /Staff\.grant/ }).first()).toBeVisible();
  await expect(log.getByRole('row', { name: /Staff\.revoke.*409/ }).first()).toBeVisible();
});

// GTM rehearsal (A11): what the team will do for each signed order, end to end.
// Register a sold campaign in the console, see the private report the
// advertiser gets, and check that only people are counted: robots that open
// the page or follow the link do not add impressions or clicks.
test('a sold campaign goes live from the console with an honest report', async ({
  page,
  request,
}) => {
  await signIn(page, ADMIN_PHONE);
  await page.goto('/equipa');
  await page.getByRole('tab', { name: 'Publicidade' }).click();
  await page.getByRole('button', { name: 'Nova campanha vendida' }).click();

  // Maputo time, as the form expects: started an hour ago, ends in 30 days.
  const maputo = (ms: number): string => new Date(ms + 2 * 3_600_000).toISOString().slice(0, 16);
  const advertiser = `Banco Ensaio ${Date.now()}`;
  const form = page.locator('form', { hasText: 'Nova campanha vendida' });
  await form.getByLabel('Anunciante', { exact: true }).fill(advertiser);
  await form.getByLabel('Espaço').selectOption('mpu');
  await form.getByLabel('Categoria').selectOption('eventos');
  await form.getByLabel('Início').fill(maputo(Date.now() - 3_600_000));
  await form.getByLabel('Fim').fill(maputo(Date.now() + 30 * 86_400_000));
  await form.getByLabel('Preço acordado, total sem IVA (MT)').fill('45000');
  await form.getByLabel('Referência da factura').fill('FT 2026/001');
  await form.getByLabel('Frase (aparece por baixo do nome)').fill('Crédito para o seu evento');
  await form.getByLabel('Link de destino (https)').fill('https://example.com/ensaio');
  await form.getByLabel('Ou o endereço da imagem (https)').fill('https://example.com/ensaio.webp');
  await form.getByRole('button', { name: 'Registar campanha' }).click();
  await expect(form.getByText(`A campanha de ${advertiser} foi registada.`)).toBeVisible();

  // The console lists it as live, with the agreed price.
  const row = page.getByRole('row', { name: new RegExp(advertiser) });
  await expect(row).toContainText('No ar');
  await expect(row).toContainText(/45\s000,00\sMT/);

  // The advertiser's report link opens without an account.
  const link = form.getByRole('link', { name: /\/anunciar\/relatorio\// });
  const href = (await link.getAttribute('href')) ?? '';
  const token = href.split('/anunciar/relatorio/')[1] ?? '';
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const report = async (): Promise<{ impressions: number; clicks: number; state: string }> =>
    (await (await request.get(`${API}/ads/report/${token}`)).json()) as {
      impressions: number;
      clicks: number;
      state: string;
    };
  expect(await report()).toMatchObject({ state: 'live', impressions: 0, clicks: 0 });

  // A robot asks for the slot: served, never counted.
  for (let i = 0; i < 5; i++) {
    await request.get(`${API}/ads?placement=mpu&category=eventos&count=0`);
  }
  expect((await report()).impressions).toBe(0);

  // People: every time this campaign is the one shown, it counts once.
  let shown = 0;
  let adId = '';
  for (let i = 0; i < 20; i++) {
    const res = await request.get(`${API}/ads?placement=mpu&category=eventos`);
    const { ad } = (await res.json()) as { ad: { id: string; advertiser: string } | null };
    if (ad?.advertiser === advertiser) {
      shown++;
      adId = ad.id;
    }
  }
  expect(shown).toBeGreaterThan(0);
  expect((await report()).impressions).toBe(shown);

  // A link preview or crawler following the link is sent on, not counted; a
  // person's click is.
  const bot = await request.get(`/api/spot/${adId}/click`, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' },
    maxRedirects: 0,
  });
  expect(bot.status()).toBeLessThan(400);
  expect((await report()).clicks).toBe(0);
  const person = await request.get(`/api/spot/${adId}/click`, { maxRedirects: 0 });
  expect(person.status()).toBeLessThan(400);
  expect((await report()).clicks).toBe(1);

  // The page the advertiser opens shows the same numbers.
  const view = await page.context().newPage();
  await view.goto(href);
  await expect(view.getByRole('heading', { name: `${advertiser} no Nhonga` })).toBeVisible();
  await expect(view.getByText('Espaço lateral · Eventos · No ar')).toBeVisible();
  await expect(view.getByText('cliques para o seu site')).toBeVisible();
  await view.close();

  // Done: take it off so other tests see the slot as it was.
  await row.getByRole('button', { name: `Terminar a campanha de ${advertiser}` }).click();
  await row.getByRole('button', { name: 'Sim, terminar' }).click();
  await expect(row).toContainText('Terminada');
});

// AUD-62: the team takes a seller off Nhonga from the console, and can undo it.
test('an admin suspends a shop and puts it back', async ({ page, request, browser }) => {
  const seller = freshPhone();
  const theirs = await browser.newContext({ baseURL: 'http://localhost:3101', locale: 'pt-MZ' });
  const theirPage = await theirs.newPage();
  await signIn(theirPage, seller);
  const shopName = `Loja Suspensa ${Date.now()}`;
  const made = await theirPage.request.post('/api/listings', {
    data: { title: 'Bicicleta usada', category: 'eventos', priceCents: 100000, shopName },
  });
  expect(made.ok(), await made.text()).toBe(true);
  const slug = shopName.toLowerCase().replace(/ /g, '-');
  expect((await request.get(`http://localhost:3101/loja/${slug}`)).status()).toBe(200);

  await signIn(page, ADMIN_PHONE);
  await request.post(`${API}/staff`, {
    headers: { 'x-admin-token': E2E_ADMIN_TOKEN },
    data: { phone: ADMIN_PHONE, role: 'admin' },
  });
  await page.goto('/equipa');
  await page.getByRole('tab', { name: 'Suspender' }).click();
  await page.getByLabel('Endereço da loja').fill(`https://nhonga.co.mz/loja/${slug}`);
  await page.getByRole('button', { name: 'Suspender loja' }).click();
  await expect(page.getByText('Escreva o motivo.')).toBeVisible();
  await page.getByLabel('Motivo (só a equipa lê)').fill('Burla confirmada por três pessoas');
  await page.getByRole('button', { name: 'Suspender loja' }).click();
  await page.getByRole('button', { name: 'Sim, suspender' }).click();
  await expect(page.getByText(`A loja ${slug} foi suspensa`)).toBeVisible();
  const axe = await new AxeBuilder({ page }).include('.staff__panel').analyze();
  expect(axe.violations).toEqual([]);

  // Their session is over at once.
  const after = await theirPage.request.post('/api/listings', {
    data: { title: 'Outra bicicleta', category: 'eventos', priceCents: 100000 },
  });
  expect(after.status()).toBe(401);
  await theirs.close();

  await page.getByLabel('Endereço da loja').fill(slug);
  await page.getByRole('button', { name: 'Repor loja' }).click();
  await expect(page.getByText(`A loja ${slug} foi reposta`)).toBeVisible();
});

// SEC-29. The six digits an authenticator app would show (RFC 6238).
function totp(secret: string, at = Date.now()): string {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secret) bits += A.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac('sha1', key).update(counter).digest();
  const o = mac[mac.length - 1]! & 15;
  return String((mac.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

test('a staff member turns on the second factor, and a new session must show the code', async ({
  page,
  request,
  browser,
}) => {
  // A colleague of their own, so the shared admin of the other tests is untouched.
  await signIn(page, ADMIN_PHONE);
  await request.post(`${API}/staff`, {
    headers: { 'x-admin-token': E2E_ADMIN_TOKEN },
    data: { phone: ADMIN_PHONE, role: 'admin' },
  });
  const colleague = freshPhone();
  const first = await browser.newContext({ baseURL: 'http://localhost:3101', locale: 'pt-MZ' });
  const theirs = await first.newPage();
  await signIn(theirs, colleague);
  const granted = await page.request.post('/api/staff/members', {
    data: { phone: colleague, role: 'support' },
  });
  expect(granted.ok(), await granted.text()).toBe(true);

  // Not set up yet: the console works and offers it.
  await theirs.goto('/equipa');
  await expect(theirs.getByRole('tablist', { name: 'Áreas da consola' })).toBeVisible();
  await theirs.getByRole('button', { name: 'Ligar verificação em dois passos' }).click();
  await expect(theirs.getByRole('img', { name: /Código QR/ })).toBeVisible();
  const secret = (await theirs.locator('.staff__secret').innerText()).replace(/\s/g, '');
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  await theirs.getByLabel('Código da aplicação').fill('000000');
  await theirs.getByRole('button', { name: 'Confirmar' }).click();
  await expect(theirs.getByRole('alert').filter({ hasText: 'Código errado.' })).toBeVisible();
  await theirs.getByLabel('Código da aplicação').fill(totp(secret));
  await theirs.getByRole('button', { name: 'Confirmar' }).click();
  await expect(theirs.getByText('Verificação em dois passos: ligada.')).toBeVisible();
  await first.close();

  // A new sign-in on the same number: the phone code alone no longer opens it.
  const second = await browser.newContext({ baseURL: 'http://localhost:3101', locale: 'pt-MZ' });
  const again = await second.newPage();
  await signIn(again, colleague);
  const closed = await again.request.get('/api/staff/complaints');
  expect(closed.status()).toBe(403);
  await again.goto('/equipa');
  await expect(again.getByRole('heading', { name: 'Verificação em dois passos' })).toBeVisible();
  await expect(again.getByRole('tablist')).toHaveCount(0);
  // A code is good once, so this one comes from the next 30 seconds.
  await again.getByLabel('Código').fill(totp(secret, Date.now() + 30_000));
  await again.getByRole('button', { name: 'Confirmar' }).click();
  await expect(again.getByRole('tablist', { name: 'Áreas da consola' })).toBeVisible();
  expect((await again.request.get('/api/staff/complaints')).status()).toBe(200);
  await second.close();

  // The admin sees who has it, and can take it off after a lost phone.
  await page.goto('/equipa');
  await page.getByRole('tab', { name: 'Equipa' }).click();
  const row = page.locator('.staff__item', { hasText: `+258${colleague}` });
  await expect(row.getByText('Dois passos: ligada')).toBeVisible();
  await row.getByRole('button', { name: /Repor dois passos/ }).click();
  await expect(row.getByText('Dois passos: por ligar')).toBeVisible();
});
