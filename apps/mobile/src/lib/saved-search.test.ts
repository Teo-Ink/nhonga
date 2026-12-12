import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { savedSearchFor, searchFromHref } from './saved-search.ts';

describe('saved searches', () => {
  it('saves the search in the website shape', () => {
    assert.deepEqual(
      savedSearchFor({
        q: ' hilux ',
        category: 'viaturas',
        categoryLabel: 'Viaturas',
        maxCents: 50_000_000,
        sort: 'price_asc',
      }),
      {
        label: '«hilux» em Viaturas',
        href: '/pesquisa?q=hilux&category=viaturas&maxPrice=50000000&sort=price_asc',
        query: {
          q: 'hilux',
          categorySlug: 'viaturas',
          maxPriceCents: 50_000_000,
          sort: 'price_asc',
        },
      },
    );
    assert.equal(savedSearchFor({ q: 'casa', category: '' })?.label, '«casa»');
    assert.equal(
      savedSearchFor({ q: '', category: 'imoveis', categoryLabel: 'Imóveis' })?.label,
      'Imóveis',
    );
  });

  it('has nothing to save without text or category', () => {
    assert.equal(savedSearchFor({ q: '  ', category: '' }), null);
  });

  it('opens a search saved on the phone or on the site', () => {
    assert.deepEqual(searchFromHref('/pesquisa?q=hilux&category=viaturas'), {
      q: 'hilux',
      category: 'viaturas',
    });
    assert.deepEqual(searchFromHref('/categoria/imoveis?q=T3'), { q: 'T3', category: 'imoveis' });
    assert.deepEqual(searchFromHref('/pesquisa'), { q: '', category: '' });
  });
});
