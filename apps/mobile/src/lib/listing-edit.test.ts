import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkEdit, formFrom, isStoredPhoto } from './listing-edit.ts';

const product = {
  title: 'Toyota Hilux 2015',
  description: null,
  priceCents: 35_000_000,
  images: [{ url: '/api/media/abc' }, { url: 'https://cdn.example/x.webp' }, { url: '/ph?x' }],
};

describe('listing edit', () => {
  it('starts from the listing, price with thousands dots, only photos the API takes back', () => {
    assert.deepEqual(formFrom(product), {
      title: 'Toyota Hilux 2015',
      description: '',
      price: '350.000',
      photos: ['/api/media/abc', 'https://cdn.example/x.webp'],
    });
    assert.equal(formFrom({ ...product, priceCents: 0 }).price, '');
    assert.equal(isStoredPhoto('data:image/jpeg;base64,xx'), false);
  });

  it('sends title, category, price in cents and the photos', () => {
    const r = checkEdit({ ...formFrom(product), price: '340.000', title: '  Hilux  ' }, 'viaturas');
    assert.deepEqual(r, {
      ok: true,
      edit: {
        title: 'Hilux',
        category: 'viaturas',
        description: '',
        priceCents: 34_000_000,
        photos: ['/api/media/abc', 'https://cdn.example/x.webp'],
      },
    });
  });

  it('refuses a short title, a bad price, or no photo where one is needed', () => {
    const f = formFrom(product);
    assert.equal(checkEdit({ ...f, title: 'ab' }, 'viaturas').ok, false);
    assert.equal(checkEdit({ ...f, price: 'abc' }, 'viaturas').ok, false);
    assert.equal(checkEdit({ ...f, photos: [] }, 'viaturas').ok, false);
    assert.equal(checkEdit({ ...f, photos: [] }, 'empregos').ok, true);
  });
});
