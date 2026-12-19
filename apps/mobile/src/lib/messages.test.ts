import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canSend, firstMessage, linkLabel, whenLabel } from './messages.ts';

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

describe('linkLabel', () => {
  it('keeps an ordinary title', () => {
    assert.equal(linkLabel('Hilux 2015, 4x4'), 'Hilux 2015, 4x4');
  });
  it('makes it one line and removes hidden characters', () => {
    assert.equal(linkLabel('  Casa\n\nT3\u202e em  Tete\u0000 '), 'Casa T3 em Tete');
  });
  it('drops a value that carries a web address', () => {
    assert.equal(linkLabel('Pague em https://exemplo.test/x'), undefined);
    assert.equal(linkLabel('veja www.exemplo.test'), undefined);
    assert.equal(linkLabel('pague em banco-falso.com agora'), undefined);
  });
  it('cuts a long value', () => {
    const out = linkLabel('a'.repeat(500));
    assert.equal(out?.length, 120);
    assert.ok(out?.endsWith('…'));
  });
  it('returns nothing for empty or missing values', () => {
    assert.equal(linkLabel(undefined), undefined);
    assert.equal(linkLabel('   '), undefined);
    assert.equal(linkLabel(['a', 'b'] as unknown as string), undefined);
  });
});
