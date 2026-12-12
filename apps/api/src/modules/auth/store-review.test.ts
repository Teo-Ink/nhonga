import { describe, expect, it } from 'vitest';
import { parseStoreReviewLogin } from './auth.service.js';

describe('parseStoreReviewLogin', () => {
  it('reads "number:code"', () => {
    expect(parseStoreReviewLogin('847771234:582913')).toEqual({
      phoneE164: '+258847771234',
      code: '582913',
    });
    expect(parseStoreReviewLogin(' +258 84 777 1234 : 582913 '.replace(' : ', ':'))).toEqual({
      phoneE164: '+258847771234',
      code: '582913',
    });
  });

  it('is off for the placeholder, bad numbers and guessable codes', () => {
    for (const raw of [
      undefined,
      '',
      'definir-chave',
      '847771234',
      '847771234:12345',
      '123:582913',
      '847771234:000000',
      '847771234:123456',
    ]) {
      expect(parseStoreReviewLogin(raw)).toBeNull();
    }
  });
});
