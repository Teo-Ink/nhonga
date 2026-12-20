import { expect, test } from '@playwright/test';

// AI-07: the support assistant takes a question by voice and answers aloud.
// The browser's speech recognition and voice are replaced by small fakes, and
// the AI call is stubbed: what is tested is that the words heard are sent as a
// normal question, the answer is shown, and the answer is spoken. On phones
// the assistant button only shows on Help and Account, so the tests use Help.
async function fakeVoice(page: import('@playwright/test').Page, heard: string | null) {
  await page.addInitScript((words) => {
    const w = window as unknown as Record<string, unknown>;
    w['__spoken'] = [];
    class FakeRecognition {
      lang = '';
      interimResults = false;
      continuous = false;
      onresult: ((e: unknown) => void) | null = null;
      onerror: (() => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        w['__recLang'] = this.lang;
        setTimeout(() => {
          if (words !== null) this.onresult?.({ results: [[{ transcript: words }]] });
          this.onend?.();
        }, 50);
      }
      abort() {
        this.onend?.();
      }
    }
    w['SpeechRecognition'] = FakeRecognition;
    w['webkitSpeechRecognition'] = FakeRecognition;
    w['SpeechSynthesisUtterance'] = class {
      lang = '';
      voice = null;
      constructor(public text: string) {}
    };
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        getVoices: () => [],
        cancel: () => {},
        speak: (u: { text: string; lang: string }) =>
          (w['__spoken'] as unknown[]).push({ text: u.text, lang: u.lang }),
      },
    });
  }, heard);
}

test('a question asked by voice is sent, answered and read aloud', async ({ page }) => {
  await fakeVoice(page, 'quanto custa o nhonga pro');
  let sent: { messages?: { role: string; content: string }[] } | null = null;
  await page.route('**/api/assistant/chat', async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ reply: 'O Pro Básico custa 500 MT por 30 dias.', configured: true }),
    });
  });
  await page.goto('/ajuda');
  await page.getByRole('button', { name: 'Abrir assistente' }).click();
  await page.getByRole('button', { name: 'Perguntar por voz' }).click();

  await expect(page.locator('.chatmsg--user')).toHaveText('quanto custa o nhonga pro');
  await expect(page.locator('.chatmsg--assistant').last()).toHaveText(
    'O Pro Básico custa 500 MT por 30 dias.',
  );
  expect(sent).toEqual({ messages: [{ role: 'user', content: 'quanto custa o nhonga pro' }] });
  expect(await page.evaluate(() => (window as unknown as { __recLang: string }).__recLang)).toBe(
    'pt-PT',
  );
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __spoken: unknown[] }).__spoken))
    .toEqual([{ text: 'O Pro Básico custa 500 meticais por 30 dias.', lang: 'pt-PT' }]);
  // A spoken question turns "Ouvir respostas" on; the customer can turn it off.
  const speak = page.getByRole('button', { name: 'Ouvir respostas' });
  await expect(speak).toHaveAttribute('aria-pressed', 'true');
  await speak.click();
  await expect(speak).toHaveAttribute('aria-pressed', 'false');
});

test('a typed question is not read aloud unless the customer asks', async ({ page }) => {
  await fakeVoice(page, null);
  await page.route('**/api/assistant/chat', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ reply: 'Publicar é grátis.', configured: true }),
    }),
  );
  await page.goto('/ajuda');
  await page.getByRole('button', { name: 'Abrir assistente' }).click();
  await page.getByPlaceholder('Escreva a sua pergunta…').fill('Publicar é pago?');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.locator('.chatmsg--assistant').last()).toHaveText('Publicar é grátis.');
  expect(
    await page.evaluate(() => (window as unknown as { __spoken: unknown[] }).__spoken),
  ).toEqual([]);
});

test('says so when nothing was heard', async ({ page }) => {
  await fakeVoice(page, null);
  await page.goto('/ajuda');
  await page.getByRole('button', { name: 'Abrir assistente' }).click();
  await page.getByRole('button', { name: 'Perguntar por voz' }).click();
  await expect(page.locator('.chatpanel__voice')).toHaveText(
    'Não ouvi nada. Toque no microfone e tente de novo.',
  );
});
