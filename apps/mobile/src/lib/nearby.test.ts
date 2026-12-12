import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nearestProvince } from './nearby.ts';

test('finds the province of a phone in Mozambique', () => {
  assert.equal(nearestProvince(-16.16, 33.6), 'TET');
  assert.equal(nearestProvince(-19.83, 34.85), 'SOF');
  assert.equal(nearestProvince(38.72, -9.14), null);
});

test('is the same file as the website', () => {
  const here = readFileSync(new URL('./nearby.ts', import.meta.url), 'utf8');
  const web = readFileSync(new URL('../../../web/lib/nearby.ts', import.meta.url), 'utf8');
  assert.equal(here, web);
});
