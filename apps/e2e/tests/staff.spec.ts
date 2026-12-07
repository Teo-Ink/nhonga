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
    'Reclamações',
    'Pagamentos',
    'Publicidade',
    'Destaques',
    'Equipa',
    'Registo',
  ]);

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

  // Support sees complaints and payments, not the team or the record, and
  // cannot refund.
  await theirPage.goto('/equipa');
  await expect(theirPage.getByText('Sessão de equipa: Apoio.')).toBeVisible();
  await expect(theirPage.getByRole('tab')).toHaveText([
    'Reclamações',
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
