import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';

/**
 * Redis, for what every request touches (ARC-01, owner's decision of
 * 7 December 2026): the general request limit (rate-limit.ts) and the cache of
 * public catalogue answers (catalog/browse-cache.ts), both shared by every API
 * task. The limits on abuse-prone writes stay in Postgres (shared-limit.ts).
 *
 * Redis is an accelerator here, never a requirement:
 *  - REDIS_URL unset: the API runs as before, counting and caching in the
 *    memory of each task (local development, the tests).
 *  - Redis unreachable or slow: a command fails within 150 ms and the caller
 *    carries on without it (the limit falls back to this task's own count, the
 *    cache is skipped). Nothing waits in a queue for Redis to come back.
 */
export const REDIS = Symbol('REDIS');
export type RedisClient = Redis;

export function openRedis(
  url: string | undefined,
  log: Pick<Logger, 'log' | 'warn'>,
): RedisClient | null {
  if (!url || url.trim() === '') {
    log.log('redis_off (REDIS_URL not set: request limit and catalogue cache are per task)');
    return null;
  }
  const client = new Redis(url.trim(), {
    connectTimeout: 2000,
    commandTimeout: 150,
    // Fail a command at once while disconnected instead of queueing it.
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
    // Keep trying to reconnect, at most every 5 seconds.
    retryStrategy: (attempt) => Math.min(attempt * 200, 5000),
  });
  // A dropped connection raises "error" on every retry: say it once a minute.
  let lastWarn = 0;
  client.on('error', (e: Error) => {
    const now = Date.now();
    if (now - lastWarn < 60_000) return;
    lastWarn = now;
    log.warn(`redis_error ${e.message}`);
  });
  client.on('ready', () => log.log('redis_ready'));
  return client;
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      useFactory: (): RedisClient | null =>
        openRedis(process.env['REDIS_URL'], new Logger('Redis')),
    },
  ],
  exports: [REDIS],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: RedisClient | null) {}

  onApplicationShutdown(): void {
    // Not quit(): that waits for a reply, and the server may be the thing that is gone.
    this.redis?.disconnect();
  }
}
