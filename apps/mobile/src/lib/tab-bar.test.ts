import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TAB_CONTENT_HEIGHT, tabBarFrame } from './tab-bar.ts';

describe('tab bar frame', () => {
  it('keeps the icons and labels above the system buttons', () => {
    for (const inset of [0, 24, 48]) {
      const f = tabBarFrame(inset);
      assert.ok(f.paddingBottom >= inset, 'the system area is padding, not content');
      assert.equal(f.height - f.paddingTop - f.paddingBottom, TAB_CONTENT_HEIGHT);
    }
  });

  it('treats a missing inset as none', () => {
    assert.equal(tabBarFrame(-5).paddingBottom, tabBarFrame(0).paddingBottom);
  });
});
