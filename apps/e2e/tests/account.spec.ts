import { expect, test } from '@playwright/test';
import { freshPhone, signIn } from './helpers';

// Flow 4 — sign in with a phone number and a code.
test('sign in with a phone number and see the account', async ({ page }) => {
  await signIn(page);
  await expect(page).toHaveURL(/\/conta/);
  await page.goto('/api/auth/me');
  await expect(page.locator('body')).toContainText('phoneE164');
});

// Flow 5 — publish: the form asks for sign-in at the end and keeps the draft.
test('publish a listing: sign in at the end, the draft survives', async ({ page }) => {
  const title = `Bicicleta de montanha ${Date.now() % 100000}`;
  await page.goto('/vender/novo');
  await page.waitForLoadState('networkidle');
  // Step 1, photos: optional in the test.
  await page.getByRole('button', { name: 'Continuar' }).click();
  // Step 2, what it is.
  await page.getByRole('textbox', { name: 'Título do anúncio' }).fill(title);
  await page.getByRole('combobox', { name: 'Categoria' }).selectOption({ label: 'Casa e Cozinha' });
  await page.getByRole('combobox', { name: 'Estado' }).selectOption({ label: 'Usado' });
  await page.getByRole('textbox', { name: 'Descrição' }).fill('Pouco usada, travões novos.');
  await page.getByRole('button', { name: 'Continuar' }).click();
  // Step 3, price and place.
  await page.getByRole('textbox', { name: 'Preço (MT)' }).fill('8500');
  await expect(page.getByRole('textbox', { name: 'Preço (MT)' })).toHaveValue('8.500');
  await page.getByRole('checkbox', { name: 'Preço negociável' }).check();
  await page.getByRole('combobox', { name: 'Província' }).selectOption({ label: 'Sofala' });
  await page.getByRole('combobox', { name: 'Distrito ou cidade' }).selectOption({ label: 'Beira' });
  await page.getByRole('button', { name: 'Continuar' }).click();
  // Step 4: publishing asks for an account; the draft and the step survive.
  await page.waitForTimeout(600); // the draft is saved after a short pause
  await page.getByRole('button', { name: /Publicar/ }).click();
  await page.waitForURL(/\/entrar/);

  await signIn(page, freshPhone(), '/vender/novo');
  await expect(page.getByText('Passo 4 de 4')).toBeVisible();
  await expect(page.locator('.newlisting__summary')).toContainText(title);
  // A first-time seller names the shop; wait until the page knows which case it is.
  const shop = page.getByRole('textbox', { name: /Nome da sua loja/ });
  await expect(shop.or(page.getByText(/A publicar como/))).toBeVisible();
  if (await shop.isVisible()) await shop.fill('Loja de Teste E2E');
  await page.getByRole('button', { name: /Publicar/ }).click();
  // The ad is live: share first, the paid boost only as a line underneath.
  await expect(page.getByRole('heading', { name: 'O seu anúncio está publicado' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Partilhar no WhatsApp' })).toBeVisible();
  await page.getByRole('link', { name: 'Ver anúncio' }).click();
  await page.waitForURL(/\/produto\//);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  // It carries the place and the terms the seller chose.
  await expect(page.locator('.pdpx__meta')).toContainText('Beira');
  await expect(page.getByText('Negociável').first()).toBeVisible();
});

// Flow 6 — message a seller, then the seller's side can block.
test('message a seller from a listing', async ({ page }) => {
  await signIn(page);
  await page.goto('/produto/nissan-almera-2013');
  await page.locator('.stickycontact').getByRole('link', { name: 'Mensagem' }).click();
  // Type only once React has taken over the form, or the text is reset.
  await page.waitForLoadState('networkidle');
  const box = page.getByPlaceholder(/Escreva a sua pergunta/);
  await box.fill('Ainda está disponível?');
  await expect(box).toHaveValue('Ainda está disponível?');
  const [sent] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith('/api/conversations') && r.request().method() === 'POST',
    ),
    page.getByRole('button', { name: 'Enviar mensagem' }).click(),
  ]);
  expect(sent.status()).toBe(201);
  await page.waitForURL(/\/mensagens\/[0-9a-f-]{36}/);
  await expect(page.getByText('Ainda está disponível?')).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Bloquear' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'bloqueou' })).toBeVisible();
});

// Flow 7 — delete the account from inside the product (app stores, law).
test('delete my account', async ({ page }) => {
  await signIn(page, freshPhone(), '/conta/privacidade');
  await expect(page.getByRole('heading', { name: 'Privacidade e conta' })).toBeVisible();
  const del = page.getByRole('button', { name: 'Eliminar a minha conta' });
  await expect(del).toBeDisabled();
  await page.getByRole('textbox', { name: /escreva ELIMINAR/ }).fill('eliminar');
  await del.click();
  await page.waitForURL(/conta=eliminada/);
  const me = await page.request.get('/api/auth/me');
  expect(await me.json()).toEqual({ user: null });
});
