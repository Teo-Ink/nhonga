import { t } from './i18n';
// Sign in with Google or Facebook from the app (AUTH-13).
//
// The website already does the provider sign-in. The app opens it in a secure
// browser tab with a PKCE challenge; the website sends back a one-time code
// to nhonga://auth, and only this app, which kept the secret behind the
// challenge, can swap that code for a session. A code caught on the way is
// useless to anyone else.
//
// Pure JavaScript on purpose: no new native module, so it ships as an
// over-the-air update to the app people already have.

export const SOCIAL_RETURN = 'nhonga://auth';
export type SocialProvider = 'google' | 'facebook';

/** The website that runs the provider sign-in, next to the API it talks to. */
export function webUrlFor(apiUrl: string, explicit?: string): string {
  if (explicit) return explicit.replace(/\/+$/, '');
  return apiUrl.replace('://api-', '://').replace('://api.', '://').replace(/\/+$/, '');
}

export function base64url(bytes: Uint8Array): string {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += abc[(n >> 18) & 63]! + abc[(n >> 12) & 63]! + abc[(n >> 6) & 63]! + abc[n & 63]!;
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i]! << 16;
    out += abc[(n >> 18) & 63]! + abc[(n >> 12) & 63]!;
  } else if (rest === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += abc[(n >> 18) & 63]! + abc[(n >> 12) & 63]! + abc[(n >> 6) & 63]!;
  }
  return out;
}

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** SHA-256 of an ASCII string (the verifier is ASCII only). */
export function sha256(text: string): Uint8Array {
  const len = text.length;
  const total = Math.ceil((len + 9) / 64) * 64;
  const m = new Uint8Array(total);
  for (let i = 0; i < len; i++) m[i] = text.charCodeAt(i) & 0xff;
  m[len] = 0x80;
  const bits = len * 8;
  m[total - 4] = (bits >>> 24) & 0xff;
  m[total - 3] = (bits >>> 16) & 0xff;
  m[total - 2] = (bits >>> 8) & 0xff;
  m[total - 1] = bits & 0xff;
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      w[i] = (m[j]! << 24) | (m[j + 1]! << 16) | (m[j + 2]! << 8) | m[j + 3]!;
    }
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!;
      const b = w[i - 2]!;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h as unknown as number[];
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e!, 6) ^ rotr(e!, 11) ^ rotr(e!, 25);
      const ch = (e! & f!) ^ (~e! & g!);
      const t1 = (hh! + S1 + ch + K[i]! + w[i]!) | 0;
      const S0 = rotr(a!, 2) ^ rotr(a!, 13) ^ rotr(a!, 22);
      const maj = (a! & b!) ^ (a! & c!) ^ (b! & c!);
      const t2 = (S0 + maj) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d! + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] = (h[0]! + a!) | 0;
    h[1] = (h[1]! + b!) | 0;
    h[2] = (h[2]! + c!) | 0;
    h[3] = (h[3]! + d!) | 0;
    h[4] = (h[4]! + e!) | 0;
    h[5] = (h[5]! + f!) | 0;
    h[6] = (h[6]! + g!) | 0;
    h[7] = (h[7]! + hh!) | 0;
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    out[i * 4] = h[i]! >>> 24;
    out[i * 4 + 1] = (h[i]! >>> 16) & 0xff;
    out[i * 4 + 2] = (h[i]! >>> 8) & 0xff;
    out[i * 4 + 3] = h[i]! & 0xff;
  }
  return out;
}

/** The S256 challenge for a verifier, as the website and API expect it. */
export function challengeFor(verifier: string): string {
  return base64url(sha256(verifier));
}

/**
 * A fresh secret for one sign-in. `uuid` is the phone's own secure random
 * UUID source (Expo's native uuidv4), used where the JS engine has no
 * crypto.getRandomValues. The result is 32 random bytes in base64url, or
 * 96 hex characters from three UUIDs (about 366 random bits).
 */
export function newVerifier(uuid?: () => string): string {
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) return base64url(c.getRandomValues(new Uint8Array(32)));
  if (!uuid) throw new Error(t('Sem gerador seguro'));
  return [uuid(), uuid(), uuid()].join('').replace(/-/g, '').toLowerCase();
}

export function startUrl(web: string, provider: SocialProvider, challenge: string): string {
  return `${web}/api/auth/social/${provider}/start?app=${encodeURIComponent(challenge)}&next=%2Fconta`;
}

export type SocialReturn =
  | { kind: 'code'; code: string }
  | { kind: 'cancelled' }
  | { kind: 'error'; reason: 'suspensa' | 'social' };

/** Reads the nhonga://auth address the website sent the browser to. */
export function readReturn(url: string): SocialReturn {
  const q = url.includes('?') ? url.slice(url.indexOf('?') + 1).split('#')[0]! : '';
  const params = new Map<string, string>();
  for (const part of q.split('&')) {
    if (!part) continue;
    const [k, v = ''] = part.split('=');
    try {
      params.set(decodeURIComponent(k!), decodeURIComponent(v));
    } catch {
      /* ignore a broken pair */
    }
  }
  const code = params.get('code');
  if (code && /^[A-Za-z0-9_-]{43}$/.test(code)) return { kind: 'code', code };
  if (params.has('cancelado')) return { kind: 'cancelled' };
  return { kind: 'error', reason: params.get('erro') === 'suspensa' ? 'suspensa' : 'social' };
}
