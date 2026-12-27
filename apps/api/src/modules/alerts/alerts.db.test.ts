import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { savedSearch } from '../../db/schema/alerts.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import type { CatalogService } from '../catalog/catalog.service.js';
import type { DeliveryService } from '../notifications/delivery.service.js';
import { AlertsService, MAX_SEARCHES } from './alerts.service.js';

// ARC-02: the scheduled pass may run in more than one place at once (two API
// tasks, or the API and the jobs task during the hand-over). Each saved search
// is claimed before it is delivered, so nobody gets the same SMS twice.
describe.skipIf(!hasTestDb)('AlertsService.runScheduled (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  const sent: string[] = [];
  const phone = `+2588470${String(Date.now()).slice(-5)}`;

  // One listing, posted just before the passes start: new for a search that
  // has never run, old for a pass that finds the search already claimed.
  const posted = new Date(Date.now() - 1000).toISOString();
  const catalog = {
    listProducts: async () => ({ total: 1, items: [{ postedAt: posted }] }),
  } as unknown as CatalogService;
  const delivery = {
    notifyPhone: async (to: string) => {
      // Slow enough that two passes overlap.
      await new Promise((r) => setTimeout(r, 30));
      sent.push(to);
      return { sms: true, push: 0, inApp: false };
    },
  } as unknown as DeliveryService;

  beforeAll(() => {
    migrateTestDb();
    ({ db, close } = openTestDb());
  });
  afterAll(async () => {
    await db.delete(savedSearch).where(eq(savedSearch.phoneE164, phone));
    await close();
  });

  it('two passes at the same moment alert each search once', async () => {
    const alerts = new AlertsService(db, catalog, delivery);
    const other = new AlertsService(db, catalog, delivery);
    await alerts.create({
      phone,
      label: 'Toyota',
      href: '/pesquisa?q=toyota',
      query: { q: 'toyota' },
    });
    await alerts.create({ phone, label: 'Casa', href: '/pesquisa?q=casa', query: { q: 'casa' } });

    const [a, b] = await Promise.all([alerts.runScheduled(), other.runScheduled()]);
    expect(sent.filter((p) => p === phone)).toHaveLength(2);
    // Between them the two passes alerted exactly as many times as SMS went out.
    expect(a.alerted + b.alerted).toBe(sent.length);
  });

  it('a later pass claims again, and finds nothing new', async () => {
    const alerts = new AlertsService(
      db,
      {
        listProducts: async () => ({ total: 1, items: [{ postedAt: '2020-01-01T00:00:00.000Z' }] }),
      } as unknown as CatalogService,
      delivery,
    );
    const before = sent.length;
    const r = await alerts.runScheduled();
    expect(r.searches).toBeGreaterThanOrEqual(2);
    expect(r.alerted).toBe(0);
    expect(sent.length).toBe(before);
  });

  // AUD-61
  it('one search that fails does not stop the others, and results come newest first', async () => {
    await db.delete(savedSearch).where(eq(savedSearch.phoneE164, phone));
    const asked: unknown[] = [];
    const alerts = new AlertsService(
      db,
      {
        listProducts: async (_l: string, f: { q?: string; sort?: string }) => {
          if (f.q === 'avaria') throw new Error('boom');
          if (f.q === 'depois') asked.push(f.sort);
          return { total: 1, items: [{ postedAt: new Date(Date.now() + 60_000).toISOString() }] };
        },
      } as unknown as CatalogService,
      delivery,
    );
    await alerts.create({ phone, label: 'A', href: '/pesquisa?q=avaria', query: { q: 'avaria' } });
    await alerts.create({
      phone,
      label: 'B',
      href: '/pesquisa?q=depois',
      query: { q: 'depois', sort: 'price_asc' },
    });
    const before = sent.length;
    await alerts.runScheduled();
    expect(asked).toEqual(['newest']);
    expect(sent.length).toBeGreaterThan(before);
  });

  it('a number keeps a bounded number of searches', async () => {
    const alerts = new AlertsService(db, catalog, delivery);
    await db.delete(savedSearch).where(eq(savedSearch.phoneE164, phone));
    const one = (i: number) =>
      alerts.create({ phone, label: `L${i}`, href: `/pesquisa?q=${i}`, query: { q: `${i}` } });
    for (let i = 0; i < MAX_SEARCHES; i++) await one(i);
    await expect(one(99)).rejects.toThrow(/até 20 alertas/);
  });
});
