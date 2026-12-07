import { describe, expect, it } from 'vitest';
import {
  BrowseCache,
  RedisBrowseCache,
  browseCacheTtlMs,
  type BrowseRedis,
} from './browse-cache.js';

describe('BrowseCache (PRE-05)', () => {
  it('shares one load between identical requests and expires', async () => {
    let now = 0;
    let loads = 0;
    const cache = new BrowseCache<number>(1000, 10, () => now);
    const load = () => Promise.resolve(++loads);
    expect(await Promise.all([cache.get('a', load), cache.get('a', load)])).toEqual([1, 1]);
    now = 999;
    expect(await cache.get('a', load)).toBe(1);
    now = 1000;
    expect(await cache.get('a', load)).toBe(2);
    expect(await cache.get('b', load)).toBe(3);
  });

  it('forgets everything on a write and never keeps a failure', async () => {
    const cache = new BrowseCache<number>(1000);
    await cache.get('a', () => Promise.resolve(1));
    cache.clear();
    expect(await cache.get('a', () => Promise.resolve(2))).toBe(2);
    await expect(cache.get('x', () => Promise.reject(new Error('db')))).rejects.toThrow('db');
    await Promise.resolve();
    expect(await cache.get('x', () => Promise.resolve(7))).toBe(7);
  });

  it('is bounded and can be switched off', async () => {
    const cache = new BrowseCache<number>(1000, 2);
    for (const k of ['a', 'b', 'c']) await cache.get(k, () => Promise.resolve(1));
    expect(cache.size).toBe(2);
    let loads = 0;
    const off = new BrowseCache<number>(0);
    await off.get('a', () => Promise.resolve(++loads));
    await off.get('a', () => Promise.resolve(++loads));
    expect(loads).toBe(2);
  });

  it('reads the lifetime from the environment', () => {
    expect(browseCacheTtlMs(undefined)).toBe(15_000);
    expect(browseCacheTtlMs('0')).toBe(0);
    expect(browseCacheTtlMs('30')).toBe(30_000);
    expect(browseCacheTtlMs('9999')).toBe(300_000);
    expect(browseCacheTtlMs('abc')).toBe(15_000);
  });
});

// ARC-01: the same cache kept in Redis and shared by every task. A stand-in
// for Redis here; common/redis.redis.test.ts runs it against a real one.
describe('RedisBrowseCache', () => {
  /** One hash of answers and one write counter, as the two scripts use them. */
  function fakeRedis(): BrowseRedis & { answers: Map<string, string>; gen: number; fail: boolean } {
    const r = {
      answers: new Map<string, string>(),
      gen: 0,
      fail: false,
      async hget(_key: string, field: string) {
        if (r.fail) throw new Error('redis away');
        return r.answers.get(field) ?? null;
      },
      async get() {
        if (r.fail) throw new Error('redis away');
        return String(r.gen);
      },
      async eval(script: string, _keys: number, ...args: (string | number)[]) {
        if (r.fail) throw new Error('redis away');
        if (script.includes('HSET')) {
          const [, , field, text, gen] = args as [string, string, string, string, string];
          if (String(r.gen) !== gen) return 0;
          r.answers.set(field, text);
          return 1;
        }
        r.gen++;
        r.answers.clear();
        return 1;
      },
    };
    return r;
  }
  const settle = () => new Promise((r) => setTimeout(r, 5));

  it('one task loads, the other is served; a write on either clears both', async () => {
    const redis = fakeRedis();
    const taskA = new RedisBrowseCache<{ n: number }>(redis, 15_000);
    const taskB = new RedisBrowseCache<{ n: number }>(redis, 15_000);
    let loads = 0;
    const load = async () => ({ n: ++loads });
    expect(await taskA.get('list', load)).toEqual({ n: 1 });
    await settle();
    expect(await taskB.get('list', load)).toEqual({ n: 1 });
    expect(loads).toBe(1);
    taskB.clear();
    await settle();
    expect(await taskA.get('list', load)).toEqual({ n: 2 });
  });

  it('shares one load between identical requests made at the same moment', async () => {
    const task = new RedisBrowseCache<number>(fakeRedis(), 15_000);
    let loads = 0;
    const load = async () => ++loads;
    expect(await Promise.all([task.get('a', load), task.get('a', load)])).toEqual([1, 1]);
  });

  it('does not store an answer whose query started before a write', async () => {
    const redis = fakeRedis();
    const task = new RedisBrowseCache<string>(redis, 15_000);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = task.get('list', async () => {
      await gate;
      return 'old';
    });
    await settle();
    task.clear();
    await settle();
    release();
    expect(await slow).toBe('old');
    await settle();
    expect(redis.answers.size).toBe(0);
    expect(await task.get('list', async () => 'new')).toBe('new');
  });

  it('with Redis away, loads every time, never throws, and reports once', async () => {
    const redis = fakeRedis();
    redis.fail = true;
    const warnings: string[] = [];
    const task = new RedisBrowseCache<number>(redis, 15_000, (m) => warnings.push(m));
    let loads = 0;
    const load = async () => ++loads;
    expect(await task.get('a', load)).toBe(1);
    expect(await task.get('a', load)).toBe(2);
    task.clear();
    await settle();
    expect(warnings).toEqual(['browse_cache_read_failed redis away']);
  });

  it('a lifetime of zero turns it off, and a failed load is passed on', async () => {
    const redis = fakeRedis();
    const off = new RedisBrowseCache<number>(redis, 0);
    let loads = 0;
    expect(await off.get('a', async () => ++loads)).toBe(1);
    expect(await off.get('a', async () => ++loads)).toBe(2);
    const on = new RedisBrowseCache<number>(redis, 15_000);
    await expect(on.get('x', () => Promise.reject(new Error('db')))).rejects.toThrow('db');
    expect(await on.get('x', async () => 7)).toBe(7);
  });
});
