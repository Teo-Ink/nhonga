import { describe, expect, it } from 'vitest';
import { purchaseRoute, shippingTo, type ListingOffer } from './purchases';

const route = (m: 'GET' | 'POST', p: string, q = '') =>
  purchaseRoute(m, p ? p.split('/') : [], new URLSearchParams(q));

describe('Compra Protegida BFF routes', () => {
  it('maps the calls the pages make', () => {
    expect(route('GET', '')).toEqual({ path: '/purchases', open: false });
    expect(route('GET', 'offer', 'product=a b')).toEqual({
      path: '/purchases/offer?product=a%20b',
      open: true,
    });
    expect(route('POST', 'abc/ship')).toEqual({ path: '/purchases/abc/ship', open: false });
    expect(route('POST', 'receive/tok')).toEqual({ path: '/purchases/receive/tok', open: true });
    expect(route('GET', 'abc/photos/p1')?.path).toBe('/purchases/abc/photos/p1');
  });
  it('nothing else exists, least of all the team’s decisions', () => {
    for (const p of ['admin/x/decide', 'abc/decide', 'abc/ship/x', '../staff', 'admin/decide']) {
      expect(route('POST', p)).toBeNull();
    }
    expect(route('GET', 'admin')).toBeNull();
    expect(route('GET', 'abc/ship')).toBeNull();
  });
  it('picks the fee of the buyer’s province', () => {
    const o = { province: 'TET', shipSameCents: 0, shipOtherCents: null } as ListingOffer;
    expect(shippingTo(o, 'TET')).toBe(0);
    expect(shippingTo(o, 'MPM')).toBeNull();
  });

  it('lets a shop turn it on for all its listings in one request (BUY-05)', () => {
    const q = new URLSearchParams();
    expect(purchaseRoute('POST', ['switch-all'], q)).toEqual({
      path: '/purchases/switch-all',
      open: false,
    });
  });
});
