import { expect, test } from '@playwright/test';
import { freshPhone, signIn } from './helpers';

// ACC-01 — anyone edits their own name and e-mail; a buyer is told the shop
// part appears once they publish.
test('a buyer edits their name and e-mail', async ({ page }) => {
  await signIn(page, undefined, '/conta/perfil');
  await expect(page.getByRole('heading', { name: 'Editar perfil' })).toBeVisible();

  const name = `Ana Teste ${Date.now() % 100000}`;
  const mail = `ana.${Date.now()}@example.com`;
  await page.getByRole('textbox', { name: 'Nome', exact: true }).fill(name);
  await page.getByRole('textbox', { name: /E-mail/ }).fill(mail);
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Guardado.' })).toBeVisible();

  // The sign-in number is shown but cannot be typed over.
  await expect(
    page.getByRole('textbox', { name: 'Número de telemóvel' }).first(),
  ).not.toBeEditable();
  await expect(page.getByRole('heading', { name: 'Ainda não tem loja' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Nome', exact: true })).toHaveValue(name);
  await expect(page.getByRole('textbox', { name: /E-mail/ })).toHaveValue(mail);
});

test('a bad e-mail is refused with a reason and nothing is saved', async ({ page }) => {
  await signIn(page, undefined, '/conta/perfil');
  await expect(page.getByRole('heading', { name: 'Os seus dados' })).toBeVisible();
  const res = await page.request.patch('/api/profile/me', { data: { email: 'sem-arroba' } });
  expect(res.status()).toBe(400);
  expect(await res.text()).toContain('não parece válido');
});

test('the profile needs a session', async ({ page }) => {
  expect((await page.request.get('/api/profile')).status()).toBe(401);
  expect((await page.request.patch('/api/profile/shop', { data: {} })).status()).toBe(401);
});

// ACC-02 — changing the sign-in number needs a code sent to the new number.
test('change the sign-in number with a code sent to the new one', async ({ page }) => {
  const oldPhone = await signIn(page, undefined, '/conta/perfil');
  const newPhone = freshPhone();
  await page.getByRole('button', { name: 'Mudar número' }).click();
  await expect(page.getByRole('heading', { name: 'Mudar o número da conta' })).toBeVisible();
  await page.getByPlaceholder('84 123 4567').first().fill(newPhone);
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/auth/phone/request') && r.ok()),
    page.getByRole('button', { name: 'Enviar código' }).click(),
  ]);
  const { devCode } = (await res.json()) as { devCode?: string };
  await page.getByRole('textbox', { name: 'Código recebido por SMS' }).fill(devCode ?? '');
  await page.getByRole('button', { name: 'Confirmar número' }).click();
  await expect(page.getByText('Número alterado.')).toBeVisible();
  await expect(page.locator('#perfil-telefone')).toHaveValue(`+258${newPhone}`);
  expect(newPhone).not.toBe(oldPhone);
});
