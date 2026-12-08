import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  checkoutMessage,
  chooseMethod,
  knownMethods,
  parseTopup,
  waitForCheckout,
  type CheckoutState,
} from './checkout.ts';

const state = (status: CheckoutState['status']): CheckoutState => ({
  id: 'p1',
  status,
  amountCents: 10_000,
  checkoutUrl: null,
  failureReason: null,
});

describe('payment methods', () => {
  it('shows only the wallets this app knows, once each, in the API order', () => {
    assert.deepEqual(knownMethods(['emola', 'mpesa', 'card', 'emola']), ['emola', 'mpesa']);
    assert.deepEqual(knownMethods(undefined), []);
    assert.deepEqual(knownMethods('mpesa'), []);
  });

  it('keeps the choice while it is on offer, else takes the first', () => {
    assert.equal(chooseMethod(['mpesa', 'emola'], 'emola'), 'emola');
    assert.equal(chooseMethod(['mpesa'], 'emola'), 'mpesa');
    assert.equal(chooseMethod(['mpesa', 'emola'], null), 'mpesa');
    assert.equal(chooseMethod([], 'mpesa'), null);
  });
});

describe('parseTopup', () => {
  it('takes whole meticais between 10 and 100 000', () => {
    assert.equal(parseTopup('500'), 500);
    assert.equal(parseTopup('1 000 MT'), 1000);
    assert.equal(parseTopup('9'), null);
    assert.equal(parseTopup(''), null);
    assert.equal(parseTopup('100000'), 100000);
    assert.equal(parseTopup('100001'), null);
  });
});

describe('checkoutMessage', () => {
  it('says what happened without promising money that has not arrived', () => {
    assert.match(checkoutMessage(state('paid')), /\+100 MT/);
    assert.match(checkoutMessage(state('failed')), /Não foi cobrado nada/);
    assert.match(checkoutMessage(state('expired')), /expirou/);
    assert.doesNotMatch(checkoutMessage(state('pending')), /carregado/);
    assert.doesNotMatch(checkoutMessage(state('review')), /carregado:/);
  });
});

describe('waitForCheckout', () => {
  const noWait = async (): Promise<void> => {};

  it('stops as soon as the payment is settled', async () => {
    const answers = [state('pending'), state('pending'), state('paid'), state('failed')];
    let n = 0;
    const got = await waitForCheckout(async () => answers[n++]!, { wait: noWait });
    assert.equal(got?.status, 'paid');
    assert.equal(n, 3);
  });

  it('gives back "pending" when nobody has confirmed in time, never "failed"', async () => {
    let n = 0;
    const got = await waitForCheckout(
      async () => {
        n++;
        return state('pending');
      },
      { tries: 4, wait: noWait },
    );
    assert.equal(got?.status, 'pending');
    assert.equal(n, 4);
  });

  it('carries on through a read that fails', async () => {
    let n = 0;
    const got = await waitForCheckout(
      async () => {
        n++;
        if (n === 1) throw new Error('offline');
        return state('paid');
      },
      { wait: noWait },
    );
    assert.equal(got?.status, 'paid');
  });

  it('returns nothing when every read failed', async () => {
    const got = await waitForCheckout(
      async () => {
        throw new Error('offline');
      },
      { tries: 2, wait: noWait },
    );
    assert.equal(got, null);
  });
});
