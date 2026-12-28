import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  feeCents,
  nextText,
  receiveLink,
  shippingTo,
  type ListingOffer,
  type Purchase,
  type PurchaseStatus,
} from './purchases.ts';

describe('Compra Protegida', () => {
  it('charges the fee of the province it goes to', () => {
    const o = { province: 'TET', shipSameCents: 0, shipOtherCents: 30000 } as ListingOffer;
    assert.equal(shippingTo(o, 'TET'), 0);
    assert.equal(shippingTo(o, 'MPM'), 30000);
    assert.equal(shippingTo({ ...o, shipOtherCents: null }, 'MPM'), null);
  });
  it('reads the fee the seller types', () => {
    assert.equal(feeCents('300'), 30000);
    assert.equal(feeCents('1.200 MT'), 120000);
    assert.equal(feeCents('0'), 0);
    assert.equal(feeCents(' '), null);
    for (const bad of ['abc', '-5', '99999', '3,5']) assert.equal(feeCents(bad), undefined);
  });
  it('tells each side what happens next, in every state', () => {
    const states: PurchaseStatus[] = [
      'awaiting_payment',
      'paid',
      'shipped',
      'delivered',
      'disputed',
      'completed',
      'refunded',
      'cancelled',
    ];
    for (const status of states)
      for (const side of ['buyer', 'seller'] as const) {
        const at = '2026-12-31T10:00:00Z';
        assert.ok(nextText({ status, side, shipBy: at, releaseAt: at } as Purchase).length > 10);
      }
  });
  it('links the receiver to the website', () => {
    assert.equal(receiveLink('https://nhonga.co.mz/', 'abc'), 'https://nhonga.co.mz/receber/abc');
  });
});
