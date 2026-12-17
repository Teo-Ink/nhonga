import { test } from 'node:test';
import assert from 'node:assert/strict';
import { thumbPath } from './thumbs.ts';

const id = '/api/media/3f0c9a54-6d1e-4f2b-9a77-0f6f3a1c2b11';

test('cards load a small copy of seller photos', () => {
  assert.equal(
    thumbPath('https://nhonga.co.mz', id, 'card', false),
    'https://nhonga.co.mz/_next/image?url=%2Fapi%2Fmedia%2F3f0c9a54-6d1e-4f2b-9a77-0f6f3a1c2b11&w=640&q=75',
  );
  assert.match(thumbPath('https://nhonga.co.mz', id, 'card', true)!, /w=256&q=40$/);
});

test('a card as wide as the phone loads a larger copy', () => {
  assert.match(thumbPath('https://nhonga.co.mz', id, 'wide', false)!, /w=828&q=75$/);
  assert.match(thumbPath('https://nhonga.co.mz', id, 'wide', true)!, /w=640&q=40$/);
});

test('the full view is lighter only with Poupar dados on', () => {
  assert.equal(thumbPath('https://nhonga.co.mz', id, 'full', false), null);
  assert.match(thumbPath('https://nhonga.co.mz', id, 'full', true)!, /w=828&q=40$/);
});

test('other photos load as they are', () => {
  assert.equal(thumbPath('https://x', 'https://live.staticflickr.com/a.jpg', 'card', true), null);
  assert.equal(thumbPath('https://x', null, 'card', true), null);
});
