import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SLIDES, slidesFor } from './banner.ts';
import { offersSocialSignIn, sellsDigitalServices } from './store-rules.ts';

describe('store rules', () => {
  it('the iPhone app sells no digital services; Android does', () => {
    assert.equal(sellsDigitalServices('ios'), false);
    assert.equal(sellsDigitalServices('android'), true);
  });

  it('the iPhone app offers Google/Facebook only beside Sign in with Apple', () => {
    assert.equal(offersSocialSignIn('ios'), false);
    assert.equal(offersSocialSignIn('ios', true), true);
    assert.equal(offersSocialSignIn('android'), true);
  });

  it('the home carousel drops the Pro plans slide where nothing is sold', () => {
    assert.ok(SLIDES.some((s) => s.href === '/planos'));
    assert.ok(!slidesFor(false).some((s) => s.href === '/planos'));
    assert.equal(slidesFor(true).length, SLIDES.length);
  });
});
