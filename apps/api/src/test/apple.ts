import { createHash, generateKeyPairSync, sign } from 'node:crypto';

/**
 * A stand-in for Apple's signing key: a real RS256 key pair, so tests run the
 * same signature check as production. `keys` is what Apple publishes at
 * https://appleid.apple.com/auth/keys.
 */
export function fakeApple(kid = 'test-kid') {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' }) as { n: string; e: string };
  const keys = [{ kty: 'RSA', kid, alg: 'RS256', use: 'sig', n: jwk.n, e: jwk.e }];
  const token = (claims: Record<string, unknown>, keyId = kid): string => {
    const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid: keyId })).toString('base64url');
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const sig = sign('RSA-SHA256', Buffer.from(`${head}.${body}`), privateKey);
    return `${head}.${body}.${sig.toString('base64url')}`;
  };
  return { keys, token };
}

export const sha256Hex = (v: string): string => createHash('sha256').update(v).digest('hex');
