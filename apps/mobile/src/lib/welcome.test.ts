import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PROVINCES, mayAskAgain, phoneLang } from './welcome.ts';
import { PROVINCE_TOWNS } from './nearby.ts';

test('the app opens in the language of the phone, Portuguese by default', () => {
  assert.equal(phoneLang('en-US'), 'en');
  assert.equal(phoneLang('pt-MZ'), 'pt');
  assert.equal(phoneLang('fr-FR'), 'pt');
  assert.equal(phoneLang(undefined), 'pt');
});

test('every province the phone can be in is on the list', () => {
  assert.deepEqual(PROVINCES.map((p) => p.code).sort(), Object.keys(PROVINCE_TOWNS).sort());
});

test('someone who said no is left alone for a week', () => {
  const now = Date.UTC(2027, 0, 30);
  const day = 24 * 60 * 60 * 1000;
  assert.equal(mayAskAgain(null, now), true);
  assert.equal(mayAskAgain(String(now - 2 * day), now), false);
  assert.equal(mayAskAgain(String(now - 8 * day), now), true);
  assert.equal(mayAskAgain('x', now), true);
});
