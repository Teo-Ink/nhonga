import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RedisBrowseCache } from '../modules/catalog/browse-cache.js';
import { rateLimitMiddleware, redisWindow, type RateLimitOptions } from './rate-limit.js';
import { openRedis } from './redis.module.js';

// ARC-01: the request limit and the catalogue cache shared by every API task.
// These run against a real Redis (TEST_REDIS_URL; a service container in CI).
const URL = process.env['TEST_REDIS_URL'] ?? '';
const quiet = { log: () => {}, warn: () => {} };
// Commands are refused, not queued, until the connection is up (by design:
// the API never waits for Redis). The tests wait for it once.
const connected = async (): Promise<Redis> => {
  const client = openRedis(URL, quiet)!;
  await once(client, 'ready');
  return client;
};

function call(
  mw: ReturnType<typeof rateLimitMiddleware>,
  ip: string,
): Promise<{ status: number; headers: Record<string, string>; passed: boolean }> {
  const out = { status: 200, headers: {} as Record<string, string>, passed: false };
  const res = {
    setHeader: (k: string, v: string) => void (out.headers[k] = v),
    status: (c: number) => ((out.status = c), res),
    type: () => res,
    json: () => res,
  };
  return mw(
    { path: '/catalog/products', method: 'GET', ip, headers: {} } as never,
    res as never,
    () => {
      out.passed = true;
    },
  ).then(() => out);
}

describe.skipIf(URL === '')('Request limit shared through Redis', () => {
  let redis: Redis;
  beforeAll(async () => {
    redis = await connected();
  });
  afterAll(() => redis.disconnect());

  const opts = (limit: number, windowMs = 60_000): RateLimitOptions => ({
    perSession: { limit, windowMs },
    perIp: { limit, windowMs },
    exempt: ['/health'],
  });

  it('two tasks give one client one budget, not one each', async () => {
    const ip = `10.0.0.${randomUUID()}`;
    const taskA = rateLimitMiddleware(opts(5), redisWindow(redis));
    const taskB = rateLimitMiddleware(opts(5), redisWindow(redis));
    const answers = [];
    for (let i = 0; i < 7; i++) answers.push(await call(i % 2 ? taskB : taskA, ip));
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200, 200, 200, 429, 429]);
    expect(answers.map((a) => a.headers['RateLimit-Remaining'])).toEqual([
      '4',
      '3',
      '2',
      '1',
      '0',
      '0',
      '0',
    ]);
    expect(Number(answers[5]!.headers['Retry-After'])).toBeGreaterThan(0);

    // Without Redis the same seven requests all pass: each task counts alone.
    const aloneA = rateLimitMiddleware(opts(5));
    const aloneB = rateLimitMiddleware(opts(5));
    const alone = [];
    for (let i = 0; i < 7; i++) alone.push(await call(i % 2 ? aloneB : aloneA, ip));
    expect(alone.every((a) => a.passed)).toBe(true);
  });

  it('the window ends: the counter has an expiry and the client is let in again', async () => {
    const ip = `10.0.1.${randomUUID()}`;
    const mw = rateLimitMiddleware(opts(1, 300), redisWindow(redis));
    expect((await call(mw, ip)).passed).toBe(true);
    expect((await call(mw, ip)).status).toBe(429);
    const ttl = await redis.pttl(`rl:i:${ip}`);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(300);
    await new Promise((r) => setTimeout(r, 350));
    expect((await call(mw, ip)).passed).toBe(true);
  });

  it('a counter that lost its expiry gets one back', async () => {
    const ip = `10.0.2.${randomUUID()}`;
    await redis.set(`rl:i:${ip}`, '3'); // no expiry: would never reset
    const mw = rateLimitMiddleware(opts(10), redisWindow(redis));
    await call(mw, ip);
    expect(await redis.pttl(`rl:i:${ip}`)).toBeGreaterThan(0);
  });

  it('with Redis away, this task’s own count decides and the request is not delayed', async () => {
    const away = openRedis('redis://127.0.0.1:1', quiet)!; // nothing listens there
    const errors: unknown[] = [];
    try {
      const mw = rateLimitMiddleware(opts(2), redisWindow(away), (e) => errors.push(e));
      const ip = `10.0.3.${randomUUID()}`;
      const started = Date.now();
      const statuses = [];
      for (let i = 0; i < 3; i++) statuses.push((await call(mw, ip)).status);
      expect(statuses).toEqual([200, 200, 429]);
      expect(errors).toHaveLength(3);
      expect(Date.now() - started).toBeLessThan(1500);
    } finally {
      away.disconnect();
    }
  });
});

describe.skipIf(URL === '')('Catalogue cache shared through Redis', () => {
  let a: Redis;
  let b: Redis;
  beforeAll(async () => {
    a = await connected();
    b = await connected();
  });
  afterAll(() => {
    a.disconnect();
    b.disconnect();
  });
  const settle = () => new Promise((r) => setTimeout(r, 60));

  it('an answer loaded by one task serves the other, until a write on either clears it', async () => {
    const taskA = new RedisBrowseCache<{ n: number }>(a, 15_000);
    const taskB = new RedisBrowseCache<{ n: number }>(b, 15_000);
    taskA.clear();
    await settle();
    const key = `list:${randomUUID()}`;
    let loads = 0;
    const load = async () => ({ n: ++loads });

    expect(await taskA.get(key, load)).toEqual({ n: 1 });
    await settle();
    expect(await taskB.get(key, load)).toEqual({ n: 1 });
    expect(await taskA.get(key, load)).toEqual({ n: 1 });
    expect(loads).toBe(1);

    taskB.clear(); // a listing was written through task B
    await settle();
    expect(await taskA.get(key, load)).toEqual({ n: 2 });
    expect(loads).toBe(2);
  });

  it('identical questions at the same moment share one load', async () => {
    const task = new RedisBrowseCache<number>(a, 15_000);
    const key = `list:${randomUUID()}`;
    let loads = 0;
    const load = async () => {
      loads++;
      await new Promise((r) => setTimeout(r, 30));
      return 7;
    };
    expect(
      await Promise.all([task.get(key, load), task.get(key, load), task.get(key, load)]),
    ).toEqual([7, 7, 7]);
    expect(loads).toBe(1);
  });

  it('a query that started before a write does not put the old answer back', async () => {
    const taskA = new RedisBrowseCache<string>(a, 15_000);
    const taskB = new RedisBrowseCache<string>(b, 15_000);
    const key = `list:${randomUUID()}`;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = taskA.get(key, async () => {
      await gate;
      return 'before the write';
    });
    await settle(); // the slow query has read the cache and is at the database
    taskB.clear(); // the write
    await settle();
    release();
    expect(await slow).toBe('before the write'); // its own caller still gets it
    await settle();
    expect(await taskB.get(key, async () => 'after the write')).toBe('after the write');
  });

  it('answers expire with the cache lifetime', async () => {
    const task = new RedisBrowseCache<number>(a, 200);
    task.clear();
    await settle();
    const key = `list:${randomUUID()}`;
    let loads = 0;
    const load = async () => ++loads;
    expect(await task.get(key, load)).toBe(1);
    await settle();
    expect(await task.get(key, load)).toBe(1);
    await new Promise((r) => setTimeout(r, 260));
    expect(await task.get(key, load)).toBe(2);
  });

  it('with Redis away the answer comes from the database, and it is reported once', async () => {
    const away = openRedis('redis://127.0.0.1:1', quiet)!;
    const warnings: string[] = [];
    try {
      const task = new RedisBrowseCache<number>(away, 15_000, (m) => warnings.push(m));
      let loads = 0;
      const load = async () => ++loads;
      expect(await task.get('k', load)).toBe(1);
      expect(await task.get('k', load)).toBe(2);
      expect(() => task.clear()).not.toThrow();
      await settle();
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/^browse_cache_read_failed /);
    } finally {
      away.disconnect();
    }
  });
});
