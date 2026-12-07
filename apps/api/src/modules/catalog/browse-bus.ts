import { randomUUID } from 'node:crypto';
import type { Sql } from '../../db/database.module.js';

/**
 * Tells the other API tasks that the catalogue changed, through Postgres
 * (ARC-01). Used when there is no Redis: with Redis the answers themselves are
 * shared (browse-cache.ts) and this is not started.
 *
 * Each task keeps public catalogue answers for a few seconds in its own
 * memory. A listing write clears the cache of the task that handled it; the
 * others would find out only when their entries expire, so a seller who
 * published and reloaded could be answered by another task and not see the
 * listing for up to 15 seconds. The writing task sends a NOTIFY and every task
 * that LISTENs clears its cache at once. Cost: one database connection per task.
 *
 * It is a hint, not a guarantee: if the notification is lost (a reconnect at
 * the wrong moment), the cache's own lifetime still bounds the staleness.
 * Nothing here may fail a request.
 */
export const CATALOG_CHANNEL = 'catalog_changed';

export class BrowseBus {
  /** Names this task, so it ignores the echo of its own announcements. */
  private readonly id = randomUUID();
  private unlisten: (() => Promise<void>) | null = null;

  constructor(
    private readonly sql: Sql,
    private readonly warn: (message: string) => void = () => {},
  ) {}

  /** Starts listening; `onChange` runs when another task announces a change. */
  async start(onChange: () => void): Promise<void> {
    try {
      // postgres.js keeps one connection for LISTEN and listens again by
      // itself after a reconnect.
      const sub = await this.sql.listen(CATALOG_CHANNEL, (from) => {
        if (from !== this.id) onChange();
      });
      this.unlisten = () => sub.unlisten();
    } catch (e) {
      this.warn(`browse_bus_listen_failed ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Announces a change to the other tasks. Never throws, never waits. */
  announce(): void {
    this.sql.notify(CATALOG_CHANNEL, this.id).catch((e: unknown) => {
      this.warn(`browse_bus_notify_failed ${e instanceof Error ? e.message : String(e)}`);
    });
  }

  async stop(): Promise<void> {
    const u = this.unlisten;
    this.unlisten = null;
    if (u) await u().catch(() => {});
  }
}
