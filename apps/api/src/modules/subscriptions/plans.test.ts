import { describe, expect, it } from 'vitest';
import {
  FREE_LIMITS,
  GRACE_DAYS,
  PRO_PLANS,
  limitsFor,
  periodPriceCents,
  planByCode,
} from './plans.js';

const DAY = 86_400_000;

describe('Nhonga Pro plans', () => {
  it('sells three plans at 500, 1 500 and 3 500 MT', () => {
    expect(PRO_PLANS.map((p) => [p.code, p.priceCents])).toEqual([
      ['pro_basico', 50_000],
      ['pro_loja', 150_000],
      ['pro_stand', 350_000],
    ]);
  });

  it('gives 10% off three months and twelve months for the price of ten', () => {
    const loja = planByCode('pro_loja')!;
    expect(periodPriceCents(loja, 1)).toBe(150_000);
    expect(periodPriceCents(loja, 3)).toBe(405_000);
    expect(periodPriceCents(loja, 12)).toBe(1_500_000);
    expect(periodPriceCents(loja, 2)).toBeUndefined();
  });

  it('reads the old single plan as Pro Loja', () => {
    expect(planByCode('pro')?.code).toBe('pro_loja');
    expect(planByCode('nope')).toBeUndefined();
  });

  it('applies the free limits to a shop without a plan', () => {
    expect(limitsFor(null, null)).toMatchObject({ plan: null, ...FREE_LIMITS });
  });

  it('keeps the plan limits through the grace period, then falls back to free', () => {
    const now = Date.UTC(2026, 10, 29);
    const lapsed = (days: number) => new Date(now - days * DAY);
    expect(limitsFor('pro_basico', new Date(now + DAY), now).listingLimit).toBe(50);
    expect(limitsFor('pro_basico', lapsed(GRACE_DAYS - 1), now).listingLimit).toBe(50);
    expect(limitsFor('pro_basico', lapsed(GRACE_DAYS + 1), now)).toMatchObject({
      plan: null,
      listingLimit: FREE_LIMITS.listingLimit,
    });
  });

  it('treats a shop marked Pro before plans had codes as Pro Loja', () => {
    const now = Date.UTC(2026, 10, 29);
    expect(limitsFor(null, new Date(now + DAY), now).plan?.code).toBe('pro_loja');
  });
});

describe('daily listing cap (GROW-07)', () => {
  it('keeps the base for free shops and lets paying shops load a catalogue', async () => {
    const { dailyListingCap } = await import('./plans.js');
    expect(dailyListingCap(null, 10)).toBe(10);
    expect(dailyListingCap('pro_basico', 10)).toBe(30);
    expect(dailyListingCap('pro_loja', 10)).toBe(100);
    expect(dailyListingCap('pro_stand', 10)).toBe(200);
    expect(dailyListingCap('pro_loja', 500)).toBe(500);
  });
});
