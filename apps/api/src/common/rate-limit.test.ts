import { describe, expect, it } from 'vitest';
import { FixedWindowLimiter, rateLimitMiddleware } from './rate-limit.js';

function fakeRes() {
  const r = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    setHeader(k: string, v: string) {
      r.headers[k] = v;
    },
    status(c: number) {
      r.statusCode = c;
      return r;
    },
    type() {
      return r;
    },
    json(b: unknown) {
      r.body = b;
      return r;
    },
  };
  return r;
}

function run(
  mw: ReturnType<typeof rateLimitMiddleware>,
  req: { path: string; method?: string; ip?: string; authorization?: string },
) {
  const res = fakeRes();
  let passed = false;
  mw(
    {
      path: req.path,
      method: req.method ?? 'GET',
      ip: req.ip ?? '1.2.3.4',
      headers: req.authorization ? { authorization: req.authorization } : {},
    } as never,
    res as never,
    () => {
      passed = true;
    },
  );
  return { passed, res };
}

describe('FixedWindowLimiter', () => {
  it('allows up to the limit then asks to wait, and resets after the window', () => {
    let t = 0;
    const l = new FixedWindowLimiter(() => t);
    const rule = { limit: 2, windowMs: 1000 };
    expect(l.hit('a', rule)).toBe(0);
    expect(l.hit('a', rule)).toBe(0);
    expect(l.hit('a', rule)).toBe(1000);
    t = 400;
    expect(l.hit('a', rule)).toBe(600);
    t = 1000;
    expect(l.hit('a', rule)).toBe(0);
  });
});

describe('rateLimitMiddleware', () => {
  const opts = {
    perSession: { limit: 2, windowMs: 60_000 },
    perIp: { limit: 3, windowMs: 60_000 },
    exempt: ['/checkout/webhooks/', '/health'],
    now: () => 0,
  };

  it('limits by session when signed in, independently of the shared IP', () => {
    const mw = rateLimitMiddleware(opts);
    const a = { path: '/wallet', authorization: 'Bearer aaa' };
    const b = { path: '/wallet', authorization: 'Bearer bbb' };
    expect(run(mw, a).passed).toBe(true);
    expect(run(mw, a).passed).toBe(true);
    const third = run(mw, a);
    expect(third.passed).toBe(false);
    expect(third.res.statusCode).toBe(429);
    expect(third.res.headers['Retry-After']).toBe('60');
    expect(third.res.headers['RateLimit-Remaining']).toBe('0');
    // Another session behind the same IP is unaffected.
    expect(run(mw, b).passed).toBe(true);
  });

  it('tells every client how much of its budget is left (API-03)', () => {
    const mw = rateLimitMiddleware(opts);
    const first = run(mw, { path: '/catalog/products' });
    expect(first.res.headers['RateLimit-Limit']).toBe('3');
    expect(first.res.headers['RateLimit-Remaining']).toBe('2');
    expect(first.res.headers['RateLimit-Reset']).toBe('60');
    expect(first.res.headers['Retry-After']).toBeUndefined();
    expect(run(mw, { path: '/catalog/products' }).res.headers['RateLimit-Remaining']).toBe('1');
  });

  it('limits anonymous traffic by IP', () => {
    const mw = rateLimitMiddleware(opts);
    for (let i = 0; i < 3; i++) expect(run(mw, { path: '/catalog/products' }).passed).toBe(true);
    expect(run(mw, { path: '/catalog/products' }).passed).toBe(false);
    expect(run(mw, { path: '/catalog/products', ip: '5.6.7.8' }).passed).toBe(true);
  });

  it('never limits payment webhooks or health checks', () => {
    const mw = rateLimitMiddleware(opts);
    for (let i = 0; i < 10; i++) {
      expect(run(mw, { path: '/checkout/webhooks/paysuite', method: 'POST' }).passed).toBe(true);
      expect(run(mw, { path: '/health/ready' }).passed).toBe(true);
    }
  });
});

// ARC-01: with Redis, the count that decides is the one all tasks share. These
// use a stand-in for Redis; redis.redis.test.ts runs the same against a real one.
describe('rateLimitMiddleware with a shared count', () => {
  const opts = {
    perSession: { limit: 3, windowMs: 60_000 },
    perIp: { limit: 3, windowMs: 60_000 },
    exempt: ['/health'],
  };
  const shared = () => {
    const counts = new Map<string, number>();
    return {
      async hit(key: string) {
        const count = (counts.get(key) ?? 0) + 1;
        counts.set(key, count);
        return { count, resetMs: 42_000 };
      },
    };
  };
  async function ask(mw: ReturnType<typeof rateLimitMiddleware>, ip = '1.2.3.4') {
    const res = fakeRes();
    let passed = false;
    await mw(
      { path: '/catalog/products', method: 'GET', ip, headers: {} } as never,
      res as never,
      () => {
        passed = true;
      },
    );
    return { passed, res };
  }

  it('two tasks share one budget, and the headers report the shared count', async () => {
    const store = shared();
    const taskA = rateLimitMiddleware(opts, store);
    const taskB = rateLimitMiddleware(opts, store);
    expect((await ask(taskA)).passed).toBe(true);
    expect((await ask(taskB)).passed).toBe(true);
    const third = await ask(taskA);
    expect(third.passed).toBe(true);
    expect(third.res.headers['RateLimit-Remaining']).toBe('0');
    expect(third.res.headers['RateLimit-Reset']).toBe('42');
    const fourth = await ask(taskB); // task B has only seen two of them itself
    expect(fourth.passed).toBe(false);
    expect(fourth.res.statusCode).toBe(429);
    expect(fourth.res.headers['Retry-After']).toBe('42');
  });

  it('falls back to this task’s own count when the shared one cannot be asked', async () => {
    const errors: unknown[] = [];
    const broken = { hit: () => Promise.reject(new Error('redis away')) };
    const mw = rateLimitMiddleware(opts, broken, (e) => errors.push(e));
    for (let i = 0; i < 3; i++) expect((await ask(mw)).passed).toBe(true);
    const refused = await ask(mw);
    expect(refused.passed).toBe(false);
    expect(refused.res.headers['RateLimit-Reset']).toBe('60');
    expect(errors).toHaveLength(4);
  });

  it('does not ask the shared count for exempt paths', async () => {
    let asked = 0;
    const mw = rateLimitMiddleware(opts, {
      hit: async () => ({ count: ++asked, resetMs: 1 }),
    });
    const res = fakeRes();
    await mw(
      { path: '/health/ready', method: 'GET', ip: '1.2.3.4', headers: {} } as never,
      res as never,
      () => {},
    );
    expect(asked).toBe(0);
  });
});
