import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ProductListItem } from './api.ts';
import { pickCovers } from './home-modules.ts';

const item = (slug: string | null, url: string | null): ProductListItem =>
  ({
    id: `${slug}-${url}`,
    category: slug ? { slug, name: slug } : undefined,
    image: url ? { url } : null,
  }) as unknown as ProductListItem;

describe('pickCovers', () => {
  it('takes the first photo per category and leaves the others empty', () => {
    const got = pickCovers(
      [
        item('viaturas', null),
        item('viaturas', '/api/media/a'),
        item('viaturas', '/api/media/b'),
        item('moda', '/api/media/c'),
        item(null, '/api/media/d'),
      ],
      ['viaturas', 'imoveis'],
    );
    assert.deepEqual(got, { viaturas: '/api/media/a', imoveis: null });
  });
});
