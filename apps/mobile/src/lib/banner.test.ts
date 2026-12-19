import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SLIDES, gridColumns, nextIndex, shouldMove } from './banner.ts';

describe('home banner', () => {
  it('has three slides, each with somewhere to go', () => {
    assert.deepEqual(
      SLIDES.map((s) => s.key),
      ['sell', 'pro', 'ask'],
    );
    for (const s of SLIDES) assert.ok(s.title && s.text && s.cta && s.href.startsWith('/'));
  });

  it('moves to the next slide and wraps to the first', () => {
    assert.equal(nextIndex(0, 3), 1);
    assert.equal(nextIndex(2, 3), 0);
    assert.equal(nextIndex(0, 0), 0);
  });

  it('only moves by itself when it is allowed to', () => {
    assert.equal(shouldMove(3, false, false), true);
    assert.equal(shouldMove(3, true, false), false, 'stopped by the person');
    assert.equal(shouldMove(3, false, true), false, 'the phone asks for less motion');
    assert.equal(shouldMove(3, false, null), false, 'not known yet');
    assert.equal(shouldMove(1, false, false), false, 'one slide');
  });
});

describe('gridColumns', () => {
  it('is one card per row on phones, then 3, 4, 6 on tablets', () => {
    assert.deepEqual(
      [360, 559, 560, 819, 820, 1199, 1200, 1600].map(gridColumns),
      [1, 1, 3, 3, 4, 4, 6, 6],
    );
  });
});
