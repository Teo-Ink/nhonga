import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import {
  base64url,
  challengeFor,
  newVerifier,
  readReturn,
  sha256,
  startUrl,
  webUrlFor,
} from './social.ts';

describe('app sign-in with Google/Facebook (AUTH-13)', () => {
  it('hashes exactly like the server does', () => {
    for (const s of ['', 'abc', 'x'.repeat(55), 'y'.repeat(64), 'z'.repeat(130)]) {
      assert.equal(
        Buffer.from(sha256(s)).toString('hex'),
        createHash('sha256').update(s).digest('hex'),
      );
    }
    const v = randomBytes(32).toString('base64url');
    assert.equal(challengeFor(v), createHash('sha256').update(v).digest('base64url'));
    for (const n of [1, 2, 3, 31, 32]) {
      const b = randomBytes(n);
      assert.equal(base64url(b), b.toString('base64url'));
    }
  });

  it('makes a fresh secret each time, in the form the API accepts', () => {
    const a = newVerifier();
    assert.match(a, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(a, newVerifier());
    const g = globalThis.crypto;
    const uuid = () => g.randomUUID();
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
    try {
      const u = newVerifier(uuid);
      assert.match(u, /^[a-f0-9]{96}$/);
      assert.throws(() => newVerifier());
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: g, configurable: true });
    }
  });

  it('finds the website next to the API', () => {
    assert.equal(webUrlFor('https://api-staging.nhonga.co.mz'), 'https://staging.nhonga.co.mz');
    assert.equal(webUrlFor('https://api.nhonga.co.mz/'), 'https://nhonga.co.mz');
    assert.equal(webUrlFor('x', 'https://w.example/'), 'https://w.example');
    assert.equal(
      startUrl('https://w', 'google', 'c'.repeat(43)),
      `https://w/api/auth/social/google/start?app=${'c'.repeat(43)}&next=%2Fconta`,
    );
  });

  it('reads what the website sent back', () => {
    const code = 'K'.repeat(43);
    assert.deepEqual(readReturn(`nhonga://auth?code=${code}`), { kind: 'code', code });
    assert.deepEqual(readReturn('nhonga://auth?cancelado=1'), { kind: 'cancelled' });
    assert.deepEqual(readReturn('nhonga://auth?erro=suspensa'), {
      kind: 'error',
      reason: 'suspensa',
    });
    assert.deepEqual(readReturn('nhonga://auth?code=short'), { kind: 'error', reason: 'social' });
    assert.deepEqual(readReturn('nhonga://auth'), { kind: 'error', reason: 'social' });
  });
});
