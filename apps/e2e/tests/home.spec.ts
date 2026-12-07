import { expect, test } from '@playwright/test';
import { isPhone } from './helpers';

// The home page's row under the search (wide screens) and its feed.

test('the feed is six cards wide on a wide screen and two on a phone', async ({ page }) => {
  await page.goto('/');
  const cards = page.locator('.homefeed .grid--listings').first().locator('.lcard');
  // Twelve cards before the advert: whole rows at every width.
  await expect(cards).toHaveCount(12);
  const boxes = await cards.evaluateAll((els) =>
    els.map((el) => Math.round(el.getBoundingClientRect().top)),
  );
  const perRow = boxes.filter((top) => top === boxes[0]).length;
  expect(perRow).toBe(isPhone(page) ? 2 : 6);
  expect(boxes.length % perRow, 'no half-empty row').toBe(0);
});

test('the banner changes slide by itself, and can be stopped', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  const banner = page.getByRole('region', { name: 'Destaques' }).filter({ visible: true });
  await expect(banner).toBeVisible();

  const slide = (title: string) => banner.getByRole('link', { name: new RegExp(title) });
  const dot = (n: number) => banner.getByRole('button', { name: `Mostrar o destaque ${n} de 3` });

  // On arrival: the first slide, with three to choose from.
  await expect(slide('Tem algo para vender')).toBeVisible();
  await expect(dot(1)).toHaveAttribute('aria-current', 'true');

  // It moves on after five seconds.
  await page.clock.fastForward(5_200);
  await expect(dot(2)).toHaveAttribute('aria-current', 'true');
  await expect(slide('Nhonga Pro')).toBeVisible();
  await expect(slide('Nhonga Pro')).toHaveAttribute('href', '/vender/planos');

  // Stopped, it stays where it is.
  const pause = banner.getByRole('button', { name: 'Parar a rotação dos destaques' });
  await pause.click();
  await page.mouse.move(0, 0);
  await page.clock.fastForward(16_000);
  await expect(dot(2)).toHaveAttribute('aria-current', 'true');

  // A dot goes straight to its slide; the others leave the tab order.
  await dot(3).click();
  await expect(slide('A sua marca neste espaço')).toHaveAttribute('href', '/anunciar');
  await expect(banner.locator('a[tabindex="-1"]')).toHaveCount(2);

  // Started again, it carries on from there and wraps to the first.
  await banner.getByRole('button', { name: 'Retomar a rotação dos destaques' }).click();
  await page.mouse.move(0, 0);
  await page.clock.fastForward(5_200);
  await expect(dot(1)).toHaveAttribute('aria-current', 'true');
});

test('people who ask for less motion get a banner that stays put', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.goto('/');
  const banner = page.getByRole('region', { name: 'Destaques' }).filter({ visible: true });
  await page.clock.fastForward(16_000);
  await expect(banner.getByRole('button', { name: 'Mostrar o destaque 1 de 3' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  // Nothing moves by itself, so there is nothing to pause; the dots still work.
  await expect(banner.getByRole('button', { name: /rotação/ })).toHaveCount(0);
  await banner.getByRole('button', { name: 'Mostrar o destaque 2 de 3' }).click();
  await expect(banner.getByRole('link', { name: /Nhonga Pro/ })).toBeVisible();
});

test('wide screens: categories, three picks and the banner share one row', async ({ page }) => {
  test.skip(isPhone(page), 'phones show two picks and the banner under them');
  await page.goto('/');
  const deck = page.locator('.deck--top');
  const picks = deck.locator('.deck__pick');
  await expect(picks).toHaveCount(3);
  const tops = await deck
    .locator('.deck__card')
    .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(tops).toHaveLength(5);
  expect(new Set(tops).size, 'all five cards on one row').toBe(1);
  await expect(picks.nth(2)).toHaveAttribute('href', '/categoria/imoveis');
});
