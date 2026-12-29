import { describe, expect, it, vi } from 'vitest';
import { HttpException, Logger } from '@nestjs/common';
import { isMalformedId, unexpected } from './problem-details.filter.js';

describe('isMalformedId (PRE-01)', () => {
  it('recognises the Postgres error for a non-UUID id, also when wrapped', () => {
    expect(isMalformedId({ code: '22P02' })).toBe(true);
    expect(isMalformedId(new Error('Failed query', { cause: { code: '22P02' } }))).toBe(true);
  });
  it('leaves every other error alone', () => {
    expect(isMalformedId(new Error('boom'))).toBe(false);
    expect(isMalformedId({ code: '23505' })).toBe(false);
    expect(isMalformedId(null)).toBe(false);
    expect(isMalformedId('22P02')).toBe(false);
  });
});

describe('unexpected (SEC-21)', () => {
  it('a malformed id inside a controller is 404, not a fault', () => {
    const out = unexpected(new Error('Failed query', { cause: { code: '22P02' } }), 'x');
    expect(out.getStatus()).toBe(404);
    expect(unexpected({ code: '22021' }, 'x').getStatus()).toBe(404);
  });

  it('keeps an HTTP error as it is', () => {
    const same = new HttpException('nope', 409);
    expect(unexpected(same, 'x')).toBe(same);
  });

  it('a real fault answers 500 with the given words, and is logged with its stack', () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const out = unexpected(new Error('disk on fire'), 'Tente de novo.');
    expect(out.getStatus()).toBe(500);
    expect(JSON.stringify(out.getResponse())).toContain('Tente de novo.');
    expect(JSON.stringify(out.getResponse())).not.toContain('disk on fire');
    expect(String(error.mock.calls.at(-1)?.[1])).toContain('disk on fire');
    error.mockRestore();
  });
});
