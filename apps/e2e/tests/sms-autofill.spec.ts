import { expect, test } from '@playwright/test';
import { freshPhone } from './helpers';

// AUTH-15: on Android, Chrome hands the page the code of the SMS that names
// this site. The browser part is simulated; the rest is the real sign-in.
test('the code from the SMS signs in without being typed', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { OTPCredential: class {} });
    navigator.credentials.get = () =>
      new Promise((resolve) => {
        Object.assign(window, { smsArrives: (code: string) => resolve({ code } as never) });
      });
  });
  await page.goto('/entrar?next=/conta');
  await page.getByRole('textbox', { name: /Telemóvel/ }).fill(freshPhone());
  await page.getByRole('checkbox', { name: /fora de Moçambique/ }).check();
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/auth/request') && r.ok()),
    page.getByRole('button', { name: 'Enviar código' }).click(),
  ]);
  const { devCode } = (await res.json()) as { devCode: string };
  await page.evaluate(
    (code) => (window as unknown as { smsArrives: (c: string) => void }).smsArrives(code),
    devCode,
  );
  await page.waitForURL((u) => u.pathname === '/conta');
});
