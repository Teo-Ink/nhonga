import { expect, type Locator, type Page } from '@playwright/test';

/** Below 768 px the site uses the phone layout (sticky contact bar, filter sheet). */
export function isPhone(page: Page): boolean {
  return (page.viewportSize()?.width ?? 0) < 768;
}

/**
 * The seller contact controls of a listing: the sticky bar on phones, the
 * contact box beside the listing on wider screens (QA-02). The labels are
 * shorter on the bar.
 */
export function contactControls(page: Page): {
  whatsapp: Locator;
  reveal: Locator;
  message: Locator;
  tel: Locator;
} {
  const phone = isPhone(page);
  const box = page.locator(phone ? '.stickycontact' : '.contactbox');
  return {
    whatsapp: box.getByRole('button', { name: phone ? 'WhatsApp' : /WhatsApp/ }),
    reveal: box.getByRole('button', { name: phone ? /Ligar/ : /Ver número/ }),
    message: box.getByRole('link', { name: phone ? 'Mensagem' : 'Enviar mensagem' }),
    tel: box.locator('a[href^="tel:+258"]'),
  };
}

/** A fresh Mozambican number per call (the API limits codes per number). */
export function freshPhone(): string {
  return `87${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
}

/**
 * Signs in through the real OTP flow. The API runs with simulated SMS, so the
 * code comes back in the response of /api/auth/request, as on staging.
 */
export async function signIn(page: Page, phone = freshPhone(), next = '/conta'): Promise<string> {
  await page.goto(`/entrar?next=${encodeURIComponent(next)}`);
  await page.getByRole('textbox', { name: /Telemóvel/ }).fill(phone);
  // LEGAL-01: no account without agreeing to the data being handled abroad.
  await page.getByRole('checkbox', { name: /fora de Moçambique/ }).check();
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/auth/request') && r.ok()),
    page.getByRole('button', { name: 'Enviar código' }).click(),
  ]);
  const { devCode } = (await res.json()) as { devCode?: string };
  expect(devCode, 'the test API must run with SMS_MODE=mock').toMatch(/^\d{6}$/);
  // The sixth digit signs in by itself; the Entrar button stays for anyone who
  // types slowly or edits the code.
  await page.getByRole('textbox', { name: /Código recebido por SMS/ }).fill(devCode!);
  await page.waitForURL((u) => u.pathname === next.split('?')[0]);
  return phone;
}
