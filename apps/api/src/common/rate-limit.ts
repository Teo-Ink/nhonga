import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Fixed-window request limiter. Each API task counts in memory; when Redis is
 * configured the count that decides is the shared one, so a client has one
 * budget however many tasks answer it (ARC-01). If Redis cannot be asked, this
 * task's own count decides, as it did before Redis.
 *
 * Who is a "client": the session (Bearer token) when there is one, otherwise
 * the IP. Most traffic arrives from the web BFF's server, so an IP-only limit
 * would throttle every visitor at once; keying signed-in traffic by session
 * avoids that, and the IP limit mainly guards direct hits on the public API.
 * Mozambican mobile networks put many users behind one IP (CGNAT), so the IP
 * budget is generous.
 *
 * Gateway webhooks and health checks are never limited: refusing a payment
 * callback would only delay a seller's credit.
 */

export interface RateLimitRule {
  /** Requests allowed per window. */
  readonly limit: number;
  readonly windowMs: number;
}

export interface RateLimitOptions {
  readonly perSession: RateLimitRule;
  readonly perIp: RateLimitRule;
  /** Paths that are never limited (prefix match). */
  readonly exempt: readonly string[];
  readonly now?: () => number;
}

export const DEFAULT_RATE_LIMITS: RateLimitOptions = {
  perSession: { limit: 300, windowMs: 60_000 },
  // One page view on the site makes 2 to 9 API calls, and mobile operators put
  // many people behind one address (CGNAT). The WAF in front allows ~600 page
  // views per address a minute; this keeps the API from cutting in first and
  // showing an error page to everyone on that address (AUD-03).
  perIp: { limit: 6000, windowMs: 60_000 },
  exempt: ['/checkout/webhooks/', '/webhooks/payments/', '/health'],
};

export class FixedWindowLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  private lastSweep = 0;

  constructor(private readonly now: () => number = Date.now) {}

  /** Records a hit; returns how long to wait (ms) when over the limit, else 0. */
  hit(key: string, rule: RateLimitRule): number {
    return this.check(key, rule).waitMs;
  }

  /** Records a hit and reports where the client stands in its window. */
  check(key: string, rule: RateLimitRule): { waitMs: number; remaining: number; resetMs: number } {
    const t = this.now();
    this.sweep(t);
    let entry = this.hits.get(key);
    if (!entry || entry.resetAt <= t) {
      entry = { count: 1, resetAt: t + rule.windowMs };
      this.hits.set(key, entry);
    } else {
      entry.count += 1;
    }
    const resetMs = entry.resetAt - t;
    return {
      waitMs: entry.count > rule.limit ? resetMs : 0,
      remaining: Math.max(0, rule.limit - entry.count),
      resetMs,
    };
  }

  /** Drop expired windows now and then so memory stays bounded. */
  private sweep(t: number): void {
    if (t - this.lastSweep < 60_000) return;
    this.lastSweep = t;
    for (const [k, v] of this.hits) if (v.resetAt <= t) this.hits.delete(k);
  }

  get size(): number {
    return this.hits.size;
  }
}

/** A count shared by every API task: one hit, and where the window stands. */
export interface SharedWindow {
  hit(key: string, windowMs: number): Promise<{ count: number; resetMs: number }>;
}

// INCR and, on the first hit of a window, its expiry, in one step: a key can
// never be left without an expiry, which would lock a client out for good.
const HIT_SCRIPT = `
local n = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if n == 1 or ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {n, ttl}`;

/** The shared count, kept in Redis under `rl:<client>`. */
export function redisWindow(redis: {
  eval(script: string, keys: number, ...args: (string | number)[]): Promise<unknown>;
}): SharedWindow {
  return {
    async hit(key, windowMs) {
      const [count, resetMs] = (await redis.eval(HIT_SCRIPT, 1, `rl:${key}`, windowMs)) as [
        number,
        number,
      ];
      return { count: Number(count), resetMs: Number(resetMs) };
    },
  };
}

export function rateLimitMiddleware(
  opts: RateLimitOptions = DEFAULT_RATE_LIMITS,
  shared?: SharedWindow,
  onSharedError: (e: unknown) => void = () => {},
) {
  const limiter = new FixedWindowLimiter(opts.now);
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const path = req.path ?? req.url ?? '';
    if (req.method === 'OPTIONS' || opts.exempt.some((p) => path.startsWith(p))) return next();

    const authz = req.headers.authorization;
    const token = typeof authz === 'string' && authz.startsWith('Bearer ') ? authz.slice(7) : '';
    const [key, rule] = token
      ? [
          `s:${createHash('sha256').update(token).digest('base64url').slice(0, 22)}`,
          opts.perSession,
        ]
      : [`i:${req.ip ?? 'unknown'}`, opts.perIp];

    // API-03: every answer says how much budget is left, so a client can slow
    // down before it is refused (IETF draft "RateLimit header fields").
    // This task always counts, so its own number is ready if Redis is not.
    let { waitMs, remaining, resetMs } = limiter.check(key, rule);
    if (shared) {
      try {
        const all = await shared.hit(key, rule.windowMs);
        resetMs = all.resetMs;
        remaining = Math.max(0, rule.limit - all.count);
        waitMs = all.count > rule.limit ? all.resetMs : 0;
      } catch (e) {
        onSharedError(e);
      }
    }
    res.setHeader('RateLimit-Limit', String(rule.limit));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil(resetMs / 1000)));
    if (waitMs > 0) {
      const retry = Math.ceil(waitMs / 1000);
      res.setHeader('Retry-After', String(retry));
      res.status(429).type('application/problem+json').json({
        type: 'about:blank',
        title: 'Too Many Requests',
        status: 429,
        detail: 'Demasiados pedidos. Aguarde um momento e tente de novo.',
      });
      return;
    }
    next();
  };
}
