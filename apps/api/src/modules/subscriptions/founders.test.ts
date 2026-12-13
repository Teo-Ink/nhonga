import { describe, expect, it } from 'vitest';
import { claimRefusal, founderOffer, founderProUntil } from './founders.js';

describe('Loja fundadora (GROW-09)', () => {
  const offer = founderOffer({});
  const now = new Date('2027-01-05T10:00:00Z');
  const base = { offer, taken: 3, now, founderNumber: null, activeListings: 2 };

  it('defaults to 100 places, 180 days, until the end of March 2027', () => {
    expect(offer.slots).toBe(100);
    expect(offer.days).toBe(180);
    expect(offer.endsAt.toISOString()).toBe('2027-03-31T21:59:59.000Z');
    expect(founderOffer({ FOUNDER_SLOTS: '20', FOUNDER_DAYS: 'x' })).toMatchObject({
      slots: 20,
      days: 180,
    });
  });

  it('says why a shop cannot claim', () => {
    expect(claimRefusal(base)).toBeNull();
    expect(claimRefusal({ ...base, founderNumber: 7 })).toBe('already');
    expect(claimRefusal({ ...base, taken: 100 })).toBe('full');
    expect(claimRefusal({ ...base, activeListings: 0 })).toBe('no_listing');
    expect(claimRefusal({ ...base, now: new Date('2027-04-02T00:00:00Z') })).toBe('closed');
  });

  it('adds the days after a plan already paid for', () => {
    expect(founderProUntil(null, now, 90).toISOString()).toBe('2027-04-05T10:00:00.000Z');
    const paid = new Date('2027-02-01T00:00:00Z');
    expect(founderProUntil(paid, now, 90).toISOString()).toBe('2027-05-02T00:00:00.000Z');
    expect(founderProUntil(new Date('2026-12-01T00:00:00Z'), now, 90).toISOString()).toBe(
      '2027-04-05T10:00:00.000Z',
    );
  });
});
