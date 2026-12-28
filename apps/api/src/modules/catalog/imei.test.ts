import { describe, expect, it } from 'vitest';
import { parseImei, takeImei } from './imei.js';
import { checkPrice } from './price-hint.js';

describe('IMEI (TRUST-01)', () => {
  it('accepts a real one however it is typed, and nothing else', () => {
    expect(parseImei('49-015420-323751-8')).toBe('490154203237518');
    expect(parseImei('490154203237517')).toBeNull();
    expect(parseImei('000000000000000')).toBeNull();
    expect(parseImei('12345')).toBeNull();
  });
  it('never stays among the public fields', () => {
    const r = takeImei({ marca: 'Samsung', IMEI: '490154203237518' });
    expect(r).toEqual({ imei: '490154203237518', rest: { marca: 'Samsung' } });
    expect(takeImei({ imei: '123' })).toEqual({ imei: null, rest: {} });
  });
});

describe('price beside similar listings (TRUST-02)', () => {
  const hint = { count: 9, lowCents: 900, midCents: 1000, highCents: 1100 };
  it('warns about a price far below the rest', () => {
    expect(checkPrice(500, hint)?.verdict).toBe('very_low');
    expect(checkPrice(900, hint)?.verdict).toBe('good');
    expect(checkPrice(1000, hint)?.verdict).toBe('normal');
    expect(checkPrice(1500, hint)?.verdict).toBe('high');
  });
  it('says nothing without enough listings or a price', () => {
    expect(checkPrice(900, null)).toBeNull();
    expect(checkPrice(0, hint)).toBeNull();
  });
});
