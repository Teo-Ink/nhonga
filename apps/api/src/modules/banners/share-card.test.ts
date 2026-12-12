import { describe, expect, it } from 'vitest';
import { esc, priceSize, renderShareCard, shortPrice } from './share-card.js';

describe('share card (GROW-01)', () => {
  it('drops the cents from a whole price', () => {
    expect(shortPrice('1.450.000,00 MT')).toBe('1.450.000 MT');
    expect(shortPrice('12,50 MT')).toBe('12,50 MT');
  });

  it('escapes text so a title cannot break the picture', () => {
    expect(esc('<b>"A & B"</b>')).toBe('&lt;b&gt;&quot;A &amp; B&quot;&lt;/b&gt;');
    const svg = renderShareCard({
      title: 'Sofá <novo> & limpo',
      price: '18.000 MT',
      location: null,
      verified: false,
      photoDataUri: null,
    });
    expect(svg).toContain('Sofá &lt;novo&gt; &amp; limpo');
    expect(svg).not.toContain('<novo>');
  });

  it('shows the place and the verified mark only when they apply', () => {
    const base = { title: 'Casa T3', price: '6.500.000 MT', photoDataUri: null };
    const plain = renderShareCard({ ...base, location: null, verified: false });
    expect(plain).not.toContain('Vendedor verificado');
    const full = renderShareCard({ ...base, location: 'Cidade de Tete', verified: true });
    expect(full).toContain('Vendedor verificado');
    expect(full).toContain('Cidade de Tete');
  });

  it('makes long prices smaller so they fit', () => {
    expect(priceSize('18.000 MT')).toBeGreaterThan(priceSize('1.450.000.000 MT'));
  });
});
