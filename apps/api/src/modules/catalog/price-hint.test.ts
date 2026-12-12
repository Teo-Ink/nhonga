import { describe, expect, it } from 'vitest';
import { hintFrom, quantile, roundPrice, wordSets } from './price-hint.js';

describe('price help (GROW-06)', () => {
  it('tries all the words first, then fewer, longest kept', () => {
    expect(wordSets(['toyota', 'hilux', '2018', 'de'])).toEqual([['toyota', 'hilux'], ['toyota']]);
    expect(wordSets([])).toEqual([]);
  });

  it('gives the middle half of similar prices, rounded the way people write', () => {
    const mt = (n: number) => n * 100;
    const h = hintFrom([mt(17000), mt(18000), mt(18500), mt(19000), mt(25000), 0])!;
    expect(h.count).toBe(5);
    expect(h.midCents).toBe(mt(18500));
    expect(h.lowCents).toBe(mt(18000));
    expect(h.highCents).toBe(mt(19000));
  });

  it('shows nothing with too few listings', () => {
    expect(hintFrom([100, 200, 300])).toBeNull();
  });

  it('rounds and interpolates', () => {
    expect(roundPrice(1_843_700)).toBe(1_850_000);
    expect(roundPrice(145_123_400)).toBe(145_000_000);
    expect(quantile([10, 20, 30, 40], 0.5)).toBe(25);
  });
});
