import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../db/schema/index.js';
import { category, product, productVariant } from '../../db/schema/catalog.js';
import { vendor } from '../../db/schema/vendors.js';
import { TEST_DATABASE_URL, hasTestDb, migrateTestDb } from '../../test/pg.js';
import { BrowseBus } from './browse-bus.js';
import { CatalogService } from './catalog.service.js';

// ARC-01, without Redis: two API tasks, each with its own connection to the
// same database and its own cache of catalogue answers. A listing written through one must show
// in the other at once, not when the other's cache expires (15 seconds).
describe.skipIf(!hasTestDb)('Catalogue cache across API tasks (Postgres)', () => {
  const tag = randomUUID().slice(0, 6);
  const catSlug = `bus-${tag}`;
  const catId = randomUUID();
  const shopId = randomUUID();
  const task = () => {
    const sql = postgres(TEST_DATABASE_URL, { max: 5, onnotice: () => {} });
    const db = drizzle(sql, { schema });
    // The sixth argument is Redis: none, which is the arrangement under test.
    const catalog = new CatalogService(
      db,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      null,
      sql,
    );
    return { sql, db, catalog };
  };
  let a: ReturnType<typeof task>;
  let b: ReturnType<typeof task>;

  async function listing(db: (typeof a)['db'], title: string): Promise<void> {
    const id = randomUUID();
    await db.insert(product).values({
      id,
      vendorId: shopId,
      categoryId: catId,
      slug: `bus-${tag}-${randomUUID().slice(0, 6)}`,
      titlePt: title,
      descriptionPt: `${title} em bom estado`,
      attributes: {},
      status: 'active',
      publishedAt: new Date(),
    });
    await db.insert(productVariant).values({
      id: randomUUID(),
      productId: id,
      sku: `B-${randomUUID().slice(0, 8)}`,
      priceCents: 1_000_00,
      stockQuantity: 1,
    });
  }

  beforeAll(async () => {
    migrateTestDb();
    a = task();
    b = task();
    await a.db
      .insert(category)
      .values({ id: catId, slug: catSlug, namePt: 'Barramento teste', nameEn: 'Bus', level: 1 });
    await a.db.insert(vendor).values({
      id: shopId,
      slug: `loja-bus-${tag}`,
      legalName: 'Loja Bus',
      displayName: 'Loja Bus',
      vendorType: 'individual',
      status: 'active',
    });
    await listing(a.db, 'Primeiro');
    await a.catalog.onModuleInit();
    await b.catalog.onModuleInit();
  });
  afterAll(async () => {
    await a.catalog.onModuleDestroy();
    await b.catalog.onModuleDestroy();
    await a.sql.end();
    await b.sql.end();
  });

  const count = async (t: typeof a) =>
    (await t.catalog.listProductsCached('pt', { categorySlug: catSlug })).total;

  it('a write on one task clears the other task’s cache within two seconds', async () => {
    expect(await count(a)).toBe(1);
    expect(await count(b)).toBe(1);

    // Written straight to the database: neither task has been told, so both
    // still answer from what they remember. This is the cache doing its job,
    // and what task B used to keep doing for 15 seconds.
    await listing(a.db, 'Segundo');
    expect(await count(a)).toBe(1);
    expect(await count(b)).toBe(1);

    // Task A is told (as after any listing write through the API) and tells B.
    a.catalog.invalidateBrowse();
    expect(await count(a)).toBe(2);
    const started = Date.now();
    await expect.poll(() => count(b), { timeout: 2000, interval: 25 }).toBe(2);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('a task ignores the echo of its own announcement', async () => {
    const sql = postgres(TEST_DATABASE_URL, { max: 2, onnotice: () => {} });
    try {
      const bus = new BrowseBus(sql);
      let heard = 0;
      await bus.start(() => heard++);
      bus.announce();
      // Another task's announcement does arrive, which proves the wait is long enough.
      a.catalog.invalidateBrowse();
      await expect.poll(() => heard, { timeout: 2000, interval: 25 }).toBe(1);
      await new Promise((r) => setTimeout(r, 150));
      expect(heard).toBe(1);
      await bus.stop();
    } finally {
      await sql.end();
    }
  });

  it('a failed announcement is reported and does not throw', async () => {
    const warnings: string[] = [];
    const broken = { notify: () => Promise.reject(new Error('connection lost')) } as never;
    const bus = new BrowseBus(broken, (m) => warnings.push(m));
    expect(() => bus.announce()).not.toThrow();
    await new Promise((r) => setTimeout(r, 10));
    expect(warnings).toEqual(['browse_bus_notify_failed connection lost']);
  });
});
