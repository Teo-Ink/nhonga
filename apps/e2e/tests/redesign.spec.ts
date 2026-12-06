import { expect, test } from '@playwright/test';
import { contactControls, isPhone } from './helpers';

// UX-15: the things the redesign promises on a 360 px phone, and what must
// still hold at desktop width (QA-02).

for (const path of ['/', '/pesquisa?q=toyota', '/produto/nissan-almera-2013', '/termos']) {
  test(`search field in the header on ${path}`, async ({ page }) => {
    await page.goto(path);
    const box = page.locator('.wlhdr').getByRole('combobox');
    await expect(box).toBeVisible();
    const header = await page.locator('.wlhdr').boundingBox();
    // One row on phones; wider screens add the category row under it.
    expect(header!.height).toBeLessThanOrEqual(isPhone(page) ? 60 : 130);
  });
}

test('the first listing is in the first screen of the home page', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/');
  const first = await page.locator('.homefeed .lcard').first().boundingBox();
  expect(first!.y).toBeLessThan(640 - 100);
});

test('price is the first line of a card', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('.homefeed .lcard').first();
  const price = await card.locator('.lcard__price').boundingBox();
  const title = await card.locator('.lcard__title').boundingBox();
  expect(price!.y).toBeLessThan(title!.y);
});

test('results start near the top and filters open as a sheet', async ({ page }) => {
  await page.goto('/pesquisa?q=toyota');
  const first = await page.locator('.lrow').first().boundingBox();
  expect(first!.y).toBeLessThan(isPhone(page) ? 260 : 420);
  // The sheet is the phone pattern; wider screens show the filters in a column.
  test.skip(!isPhone(page), 'filters are a side column at this width');
  await page.getByRole('button', { name: /^Filtros/ }).click();
  const see = page.getByRole('button', { name: /Ver \d+ anúncios?/ });
  await expect(see).toBeVisible();
  await see.click();
  await expect(see).toBeHidden();
});

test('WhatsApp opens with the listing title and price', async ({ page }) => {
  // The real WhatsApp site is not needed: answer it locally and read the URL.
  await page.context().route(/wa\.me|whatsapp\.com/, (r) => r.fulfill({ status: 200, body: 'ok' }));
  await page.goto('/produto/nissan-almera-2013');
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    contactControls(page).whatsapp.click(),
  ]);
  await popup.waitForURL(/wa\.me/);
  const url = decodeURIComponent(popup.url());
  expect(url).toContain('vi o seu anúncio no Nhonga: Nissan Almera 2013');
  expect(url).toContain('Ainda está disponível?');
});

test('an unknown address shows the Portuguese 404', async ({ page }) => {
  const res = await page.goto('/pagina-que-nao-existe');
  expect(res!.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Página não encontrada' })).toBeVisible();
});

test('the chosen place is remembered and names the home feed', async ({ page }) => {
  await page.goto('/');
  await page.locator('.wlhdr .locpick__trigger').click();
  await page.locator('.wlhdr .locpick__row', { hasText: 'Sofala' }).click();
  await expect(page.getByRole('heading', { name: 'Novos em Sofala' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Novos em Sofala' })).toBeVisible();
});
