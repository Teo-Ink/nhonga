import { describe, expect, it } from 'vitest';
import { commissionOf, purchaseRules, shippingFor, split, whyNot } from './purchase-rules.js';

describe('Compra Protegida rules (BUY-01)', () => {
  const rules = purchaseRules({ PROTECTED_PURCHASE: 'simulated' });

  it('is off unless simulated is asked for; there is no live mode', () => {
    for (const v of [undefined, '', 'live', 'on', 'true']) {
      expect(purchaseRules({ PROTECTED_PURCHASE: v }).mode).toBe('off');
    }
    expect(rules).toMatchObject({
      mode: 'simulated',
      commissionBps: 1000,
      maxPriceCents: 1_500_000,
    });
  });

  it('Nhonga keeps only the commission, and nothing of what is refunded', () => {
    expect(split(150_000, 0, 0, 1000)).toEqual({
      refundCents: 0,
      payoutCents: 135_000,
      keptCents: 15_000,
    });
    expect(split(150_000, 0, 150_000, 1000)).toEqual({
      refundCents: 150_000,
      payoutCents: 0,
      keptCents: 0,
    });
    expect(split(150_000, 0, 50_000, 1000)).toEqual({
      refundCents: 50_000,
      payoutCents: 90_000,
      keptCents: 10_000,
    });
  });

  it('takes no commission on the carrier fee', () => {
    // 1.500 MT phone sent to another province for 300 MT.
    expect(split(150_000, 30_000, 0, 1000)).toEqual({
      refundCents: 0,
      payoutCents: 165_000,
      keptCents: 15_000,
    });
    // The product goes back, the carrier was already paid.
    expect(split(150_000, 30_000, 150_000, 1000)).toEqual({
      refundCents: 150_000,
      payoutCents: 30_000,
      keptCents: 0,
    });
  });

  it('charges the fee of the right province, and says when it is not sent', () => {
    const l = { province: 'TETE', shipSameCents: 0, shipOtherCents: 30_000 };
    expect(shippingFor(l, 'TETE')).toEqual({ cents: 0, other: false });
    expect(shippingFor(l, 'MPM')).toEqual({ cents: 30_000, other: true });
    expect(shippingFor({ ...l, shipOtherCents: null }, 'MPM')).toBeNull();
  });

  it('the parts always add up to the price, whatever the numbers', () => {
    for (const price of [1, 99, 101, 33_333, 1_499_999]) {
      for (const back of [-5, 0, 1, 50, price, price + 10, price + 900]) {
        for (const bps of [0, 333, 1000, 10_000]) {
          const s = split(price, 777, back, bps);
          expect(s.refundCents + s.payoutCents + s.keptCents).toBe(price + 777);
          expect(Math.min(s.refundCents, s.payoutCents, s.keptCents)).toBeGreaterThanOrEqual(0);
        }
      }
    }
    expect(commissionOf(150_000, 1000)).toBe(15_000);
  });

  it('says why a listing cannot use it', () => {
    const ok = {
      priceCents: 150_000,
      category: 'telemoveis',
      vendorStatus: 'active',
      inStock: true,
      province: 'MPM',
    };
    expect(whyNot(ok, rules)).toBeNull();
    expect(whyNot(ok, purchaseRules({}))).toMatch(/ainda não está disponível/);
    expect(whyNot({ ...ok, vendorStatus: 'pending_kyc' }, rules)).toMatch(/verificadas/);
    expect(whyNot({ ...ok, category: 'viaturas' }, rules)).toMatch(/categoria/);
    expect(whyNot({ ...ok, priceCents: 1_500_001 }, rules)).toMatch(/até 15/);
    expect(whyNot({ ...ok, priceCents: 0 }, rules)).toMatch(/preço/);
    expect(whyNot({ ...ok, province: null }, rules)).toMatch(/onde está/);
    expect(whyNot({ ...ok, inStock: false }, rules)).toMatch(/esgotado/);
  });
});
