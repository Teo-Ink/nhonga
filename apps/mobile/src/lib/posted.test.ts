import assert from 'node:assert/strict';
import { test } from 'node:test';
import { postedLabel } from './posted.ts';

const now = Date.UTC(2026, 11, 2, 12);
const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();

test('says today, yesterday, days, weeks and months', () => {
  assert.equal(postedLabel(ago(0), now), 'hoje');
  assert.equal(postedLabel(ago(1), now), 'ontem');
  assert.equal(postedLabel(ago(5), now), 'há 5 dias');
  assert.equal(postedLabel(ago(21), now), 'há 3 semanas');
  assert.equal(postedLabel(ago(90), now), 'há 3 meses');
});

test('a date in the future or a bad value never shows nonsense', () => {
  assert.equal(postedLabel(ago(-2), now), 'hoje');
  assert.equal(postedLabel('not a date', now), null);
  assert.equal(postedLabel(null, now), null);
});
