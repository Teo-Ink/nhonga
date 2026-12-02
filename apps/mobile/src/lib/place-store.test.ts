import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePlace } from './place-store.ts';

test('reads back a stored province', () => {
  assert.deepEqual(parsePlace('{"code":"MPM","name":"Maputo Cidade"}'), {
    code: 'MPM',
    name: 'Maputo Cidade',
  });
});

test('ignores anything that is not a province we wrote', () => {
  assert.equal(parsePlace(null), null);
  assert.equal(parsePlace('not json'), null);
  assert.equal(parsePlace('{"code":"mpm","name":"x"}'), null);
  assert.equal(parsePlace('{"code":"MPM"}'), null);
  assert.equal(parsePlace('{"code":"MPM","name":""}'), null);
  assert.equal(parsePlace('{"code":"MPM&x=1","name":"Maputo"}'), null);
});
