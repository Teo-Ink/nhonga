import { expect, test } from '@playwright/test';
import { freshPhone, signIn } from './helpers';

// TRUST-01 and TRUST-02: what a phone's page tells the buyer.
test('a phone shows its price beside equal phones, and that Nhonga has the IMEI', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const model = `X${Date.now()}`;
  const districts = (await (await page.request.get('/api/districts')).json()) as { id: string }[];
  // Three sellers, two phones each: equal phones, and the one we look at.
  const slugs: string[] = [];
  for (const [i, price] of [10_000, 10_500, 11_000, 11_500, 12_000, 5_000].entries()) {
    if (i % 2 === 0) {
      await page.context().clearCookies();
      await signIn(page, freshPhone());
    }
    const r = await page.request.post('/api/listings', {
      data: {
        title: `Samsung ${model} ${i}`,
        category: 'telemoveis',
        priceCents: price * 100,
        shopName: `Loja ${model} ${i}`,
        districtId: districts[0]?.id,
        attributes: {
          marca: 'Samsung',
          modelo: i % 2 ? model : `Samsung ${model}`,
          Estado: 'Usado',
          ...(i === 5 ? { imei: '49-015420-323751-8' } : {}),
        },
      },
    });
    expect(r.status(), await r.text()).toBe(201);
    slugs.push(((await r.json()) as { slug: string }).slug);
  }
  await page.goto(`/produto/${slugs[5]}`);
  await expect(page.getByText('Muito abaixo do normal')).toBeVisible();
  await expect(page.getByText('IMEI guardado pelo Nhonga')).toBeVisible();
  expect(await page.content()).not.toContain('490154203237518');
  await page.goto(`/produto/${slugs[4]}`);
  await expect(page.locator('.pricecheck')).toBeVisible();
  await expect(page.getByText('IMEI guardado pelo Nhonga')).toHaveCount(0);
});
