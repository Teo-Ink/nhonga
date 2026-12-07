import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRedis } from '../../common/redis.module.js';
import * as schema from '../../db/schema/index.js';
import { category, product, productVariant } from '../../db/schema/catalog.js';
import { vendor } from '../../db/schema/vendors.js';
import { TEST_DATABASE_URL, hasTestDb, migrateTestDb } from '../../test/pg.js';
import { CatalogService } from './catalog.service.js';

// ARC-01, end to end: two API tasks, each with its own database and Redis
// connections. A listing written through one shows in the other at once, not
// when a per-task cache expires (15 seconds before Redis).
const REDIS_URL = process.env['TEST_REDIS_URL'] ?? '';

describe.skipIf(!hasTestDb || REDIS_URL === '')(
  'Catalogue across API tasks (Postgres + Redis)',
  () => {
    const tag = randomUUID().slice(0, 6);
    const catSlug = `rc-${tag}`;
    const catId = randomUUID();
    const shopId = randomUUID();
    const quiet = { log: () => {}, warn: () => {} };

    async function task() {
      const sql = postgres(TEST_DATABASE_URL, { max: 5, onnotice: () => {} });
      const redis = openRedis(REDIS_URL, quiet)!;
      await once(redis, 'ready');
      const db = drizzle(sql, { schema });
      const catalog = new CatalogService(
        db,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        redis,
      );
      return { sql, db, redis, catalog };
    }
    let a: Awaited<ReturnType<typeof task>>;
    let b: Awaited<ReturnType<typeof task>>;

    async function listing(title: string): Promise<void> {
      const id = randomUUID();
      await a.db.insert(product).values({
        id,
        vendorId: shopId,
        categoryId: catId,
        slug: `rc-${tag}-${randomUUID().slice(0, 6)}`,
        titlePt: title,
        descriptionPt: `${title} em bom estado`,
        attributes: {},
        status: 'active',
        publishedAt: new Date(),
      });
      await a.db.insert(productVariant).values({
        id: randomUUID(),
        productId: id,
        sku: `R-${randomUUID().slice(0, 8)}`,
        priceCents: 1_000_00,
        stockQuantity: 1,
      });
    }

    beforeAll(async () => {
      migrateTestDb();
      a = await task();
      b = await task();
      await a.db
        .insert(category)
        .values({ id: catId, slug: catSlug, namePt: 'Cache teste', nameEn: 'Cache', level: 1 });
      await a.db.insert(vendor).values({
        id: shopId,
        slug: `loja-rc-${tag}`,
        legalName: 'Loja Cache',
        displayName: 'Loja Cache',
        vendorType: 'individual',
        status: 'active',
      });
      await listing('Primeiro');
    });
    afterAll(async () => {
      a.redis.disconnect();
      b.redis.disconnect();
      await a.sql.end();
      await b.sql.end();
    });

    const list = (t: typeof a) => t.catalog.listProductsCached('pt', { categorySlug: catSlug });

    it('a write on one task shows on the other within two seconds', async () => {
      const first = await list(a);
      expect(first.total).toBe(1);
      await new Promise((r) => setTimeout(r, 60));
      // Task B is served task A's answer: same content, though it never asked the database.
      expect(await list(b)).toEqual(first);

      // Written straight to the database: nobody was told, both still answer
      // from the cache. That is the cache doing its job.
      await listing('Segundo');
      expect((await list(a)).total).toBe(1);
      expect((await list(b)).total).toBe(1);

      // Task A is told, as after any listing write through the API.
      a.catalog.invalidateBrowse();
      await expect.poll(async () => (await list(b)).total, { timeout: 2000, interval: 25 }).toBe(2);
      expect((await list(a)).total).toBe(2);
    });
  },
);
