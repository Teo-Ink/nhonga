import { describe, expect, it } from 'vitest';
import { fill, parseMeticais, searchHref, suggestedOffer } from './deals';

describe('AI-08 helpers', () => {
  it('reads meticais the way people type them', () => {
    expect(parseMeticais('3000')).toBe(300_000);
    expect(parseMeticais('3 000')).toBe(300_000);
    expect(parseMeticais('3.000 MT')).toBe(300_000);
    expect(parseMeticais('2500,00')).toBe(250_000);
    expect(parseMeticais('')).toBeNull();
    expect(parseMeticais('0')).toBeNull();
    expect(parseMeticais('abc')).toBeNull();
  });

  it('fills placeholders', () => {
    expect(fill('Propôs {price} até {date}', { price: '2.500 MT', date: '3 de janeiro' })).toBe(
      'Propôs 2.500 MT até 3 de janeiro',
    );
  });

  it('keeps the AI filters on the link to all results', () => {
    expect(
      searchHref({
        query: 'casa alugar',
        category: 'imoveis',
        province: 'GAZ',
        district: { id: 'd1', name: 'Bilene' },
        maxPriceCents: 300_000,
      }),
    ).toBe('/pesquisa?q=casa+alugar&category=imoveis&province=GAZ&district=d1&maxPrice=300000');
  });

  it('suggests the budget only when it is below the price', () => {
    expect(suggestedOffer(400_000, 300_000)).toBe('3000');
    expect(suggestedOffer(250_000, 300_000)).toBe('');
    expect(suggestedOffer(250_000)).toBe('');
  });
});
