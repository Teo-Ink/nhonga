import { createHash } from 'node:crypto';

/**
 * Short-lived cache for public catalogue pages (PRE-05).
 *
 * The site asks the API for the same few lists on every page view (home,
 * categories, popular searches). On a 50 000-listing catalogue the unfiltered
 * list costs about 120 ms of database time, so thirty people opening the home
 * page in the same second queued for over a second each. Keeping an answer for
 * a few seconds makes that one query instead of thirty.
 *
 * - Only anonymous, read-only catalogue answers go in here.
 * - An entry holds the promise, so concurrent identical requests share one
 *   database query (no stampede).
 * - Any listing write clears it (CATALOG_CACHE_SECONDS, default 15; 0 turns
 *   it off).
 *
 * Two homes for the answers:
 *  - BrowseCache keeps them in this task's memory. A write on another task is
 *    only noticed when the entry expires. Used when there is no Redis.
 *  - RedisBrowseCache keeps them in Redis, shared by every task (ARC-01): a
 *    write on any task clears them for all, and thirty people on three tasks
 *    cost one query, not three.
 */
export interface BrowseStore<T> {
  get(key: string, load: () => Promise<T>): Promise<T>;
  clear(): void;
}

export class BrowseCache<T> implements BrowseStore<T> {
  private readonly entries = new Map<string, { at: number; value: Promise<T> }>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries = 300,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string, load: () => Promise<T>): Promise<T> {
    if (this.ttlMs <= 0) return load();
    const t = this.now();
    const hit = this.entries.get(key);
    if (hit && t - hit.at < this.ttlMs) return hit.value;

    const value = load();
    this.entries.set(key, { at: t, value });
    // A failed query must not be served again.
    value.catch(() => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
    });
    if (this.entries.size > this.maxEntries) {
      // Oldest first: Map keeps insertion order.
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    return value;
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

/** The few Redis commands the shared cache needs (ioredis has them). */
export interface BrowseRedis {
  hget(key: string, field: string): Promise<string | null>;
  get(key: string): Promise<string | null>;
  eval(script: string, keys: number, ...args: (string | number)[]): Promise<unknown>;
}

// All answers are fields of one hash, so clearing the cache is one DEL. The
// hash expires a cache lifetime after its first answer, which bounds both how
// old an answer can be and how many different questions it can hold.
const HASH = 'nh:{browse}:answers';
// Counts catalogue writes. An answer is stored only if no write happened
// since the query that produced it started: otherwise a slow query that began
// before a write could put the old answer back after the cache was cleared.
const GEN = 'nh:{browse}:gen';

const PUT_SCRIPT = `
if (redis.call('GET', KEYS[2]) or '0') ~= ARGV[3] then return 0 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
if redis.call('PTTL', KEYS[1]) < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[4]) end
return 1`;
const CLEAR_SCRIPT = `
redis.call('INCR', KEYS[2])
redis.call('DEL', KEYS[1])
return 1`;

/** An answer bigger than this is not worth sending to Redis and back. */
const MAX_ANSWER_BYTES = 256 * 1024;

export class RedisBrowseCache<T> implements BrowseStore<T> {
  /** Identical questions asked at the same moment on this task share one load. */
  private readonly loading = new Map<string, Promise<T>>();

  constructor(
    private readonly redis: BrowseRedis,
    private readonly ttlMs: number,
    private readonly warn: (message: string) => void = () => {},
  ) {}

  get(key: string, load: () => Promise<T>): Promise<T> {
    if (this.ttlMs <= 0) return load();
    const running = this.loading.get(key);
    if (running) return running;
    const value = this.fetch(key, load).finally(() => {
      if (this.loading.get(key) === value) this.loading.delete(key);
    });
    this.loading.set(key, value);
    return value;
  }

  private async fetch(key: string, load: () => Promise<T>): Promise<T> {
    const field = createHash('sha256').update(key).digest('base64url').slice(0, 22);
    let gen: string | null = null;
    try {
      const [hit, g] = await Promise.all([this.redis.hget(HASH, field), this.redis.get(GEN)]);
      if (hit !== null) return JSON.parse(hit) as T;
      gen = g ?? '0';
    } catch (e) {
      // Redis is away: answer from the database and do not try to store.
      this.problem('read', e);
      return load();
    }
    const value = await load();
    const text = JSON.stringify(value);
    if (text.length <= MAX_ANSWER_BYTES) {
      this.redis
        .eval(PUT_SCRIPT, 2, HASH, GEN, field, text, gen, this.ttlMs)
        .catch((e: unknown) => this.problem('write', e));
    }
    return value;
  }

  clear(): void {
    this.loading.clear();
    this.redis.eval(CLEAR_SCRIPT, 2, HASH, GEN).catch((e: unknown) => this.problem('clear', e));
  }

  private lastWarn = 0;
  private problem(what: string, e: unknown): void {
    const now = Date.now();
    if (now - this.lastWarn < 60_000) return;
    this.lastWarn = now;
    this.warn(`browse_cache_${what}_failed ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Cache lifetime from CATALOG_CACHE_SECONDS (default 15 s, capped at 5 min). */
export function browseCacheTtlMs(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return 15_000;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 300) * 1000 : 15_000;
}
