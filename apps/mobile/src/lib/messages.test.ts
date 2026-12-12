import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canSend, firstMessage, whenLabel } from './messages.ts';

describe('messages', () => {
  const now = new Date('2026-12-12T10:00:00Z'); // 12:00 in Maputo
  it('labels today by the hour, yesterday by word, older by date (Maputo time)', () => {
    assert.equal(whenLabel('2026-12-12T08:30:00Z', now), '10:30');
    assert.equal(whenLabel('2026-12-11T09:00:00Z', now), 'ontem');
    assert.equal(whenLabel('2026-12-01T09:00:00Z', now), '01/12');
    assert.equal(whenLabel('not a date', now), '');
  });
  it('offers a first message that names the listing', () => {
    assert.equal(firstMessage('Hilux 2015'), 'Olá! O anúncio «Hilux 2015» ainda está disponível?');
    assert.equal(firstMessage(undefined), 'Olá! Tenho interesse no seu anúncio.');
  });
  it('sends only text within the limit', () => {
    assert.equal(canSend('  '), false);
    assert.equal(canSend('Olá'), true);
    assert.equal(canSend('x'.repeat(2001)), false);
  });
});
