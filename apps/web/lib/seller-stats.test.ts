import { describe, expect, it } from 'vitest';
import { contactRate, ratingText, statNumber } from './seller-stats';

describe('seller statistics', () => {
  it('groups thousands with a dot', () => {
    expect(statNumber(0)).toBe('0');
    expect(statNumber(1234)).toBe('1.234');
    expect(statNumber(1234567)).toBe('1.234.567');
  });
  it('gives the contact rate only when there are views', () => {
    expect(contactRate(0, 1)).toBeNull();
    expect(contactRate(200, 25)).toBe('13%');
    expect(contactRate(80, 1)).toBe('1,3%');
    expect(contactRate(10, 0)).toBe('0%');
    expect(contactRate(2, 5)).toBe('100%');
  });
  it('shows a rating only after the first review', () => {
    expect(ratingText(null, 0)).toBeNull();
    expect(ratingText(4.5, 0)).toBeNull();
    expect(ratingText(4.46, 12)).toBe('4,5');
  });
});
