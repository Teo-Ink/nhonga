import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

// The owner of a saved search may check it straight away; the answer is the
// SMS the alert would send. (The check is also an ops route for staff, and for
// a while it answered the owner "not found".)
test('saving a search activates the alert and shows the message it would send', async ({
  page,
}) => {
  const phone = await signIn(page, undefined, '/pesquisa?q=toyota');
  await page.getByRole('button', { name: 'Guardar pesquisa' }).click();
  await page.getByRole('textbox', { name: 'Receber alertas no WhatsApp' }).fill(phone);
  const [ran] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/saved-searches/run')),
    page.getByRole('button', { name: 'Activar alertas' }).click(),
  ]);
  expect(ran.status()).toBe(200);
  await expect(page.getByText('Alertas activados!')).toBeVisible();
  await expect(page.getByText('Exemplo da mensagem:')).toBeVisible();
});
