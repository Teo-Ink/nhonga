import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  codeFor,
  matchStep,
  newSecret,
  otpauthUri,
  stepAt,
} from './totp.js';

// RFC 6238, appendix B: the SHA-1 secret is the ASCII "12345678901234567890".
const RFC = base32Encode(Buffer.from('12345678901234567890'));

describe('TOTP (SEC-29)', () => {
  it('gives the RFC 6238 test values (last six digits)', () => {
    expect(RFC).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(codeFor(RFC, stepAt(59_000))).toBe('287082');
    expect(codeFor(RFC, stepAt(1111111109_000))).toBe('081804');
    expect(codeFor(RFC, stepAt(1234567890_000))).toBe('005924');
    expect(codeFor(RFC, stepAt(2000000000_000))).toBe('279037');
  });

  it('accepts the step before and after, and nothing further', () => {
    const now = 1234567890_000;
    const step = stepAt(now);
    expect(matchStep(RFC, codeFor(RFC, step), now)).toBe(step);
    expect(matchStep(RFC, codeFor(RFC, step - 1), now)).toBe(step - 1);
    expect(matchStep(RFC, codeFor(RFC, step + 1), now)).toBe(step + 1);
    expect(matchStep(RFC, codeFor(RFC, step - 2), now)).toBeNull();
    expect(matchStep(RFC, '12345', now)).toBeNull();
    expect(matchStep(RFC, 'abcdef', now)).toBeNull();
    expect(matchStep(RFC, '005 924', now)).toBe(step);
  });

  it('makes a fresh 160-bit secret each time, readable by any app', () => {
    const a = newSecret();
    expect(a).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(a)).toHaveLength(20);
    expect(newSecret()).not.toBe(a);
    expect(otpauthUri(a, '+258840000000')).toBe(
      `otpauth://totp/Nhonga%3A%2B258840000000?secret=${a}&issuer=Nhonga&algorithm=SHA1&digits=6&period=30`,
    );
  });
});
