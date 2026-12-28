import assert from 'node:assert/strict';
import test from 'node:test';
import { specLabel, specValue } from './spec-label.ts';

test('listing fields read as words, with their unit', () => {
  assert.equal(specLabel('combustivel'), 'Combustível');
  assert.equal(specLabel('Material'), 'Material');
  assert.equal(specValue('km', '120000'), '120.000 km');
  assert.equal(specValue('bateria', '87'), '87%');
  assert.equal(specValue('volume', '100ml'), '100ml');
});
