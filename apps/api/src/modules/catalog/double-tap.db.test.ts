import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { category, product } from '../../db/schema/catalog.js';
import { conversation } from '../../db/schema/messaging.js';
import { vendorUser } from '../../db/schema/vendors.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { freshPhone, signIn } from '../../test/session.js';
import { AuthService } from '../auth/auth.service.js';
import { MessagingService } from '../messaging/messaging.service.js';
import { limitsFor } from '../subscriptions/plans.js';
import { CatalogService } from './catalog.service.js';

// AUD-66: on a slow connection people tap twice, and both requests run at once.
describe.skipIf(!hasTestDb)('Two taps at the same moment (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let auth: AuthService;
  let catalog: CatalogService;
  let messaging: MessagingService;
  const cat = `tap-${randomUUID().slice(0, 8)}`;

  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    auth = new AuthService(db);
    const none = {} as never;
    catalog = new CatalogService(db, none, auth, none, none);
    messaging = new MessagingService(db, auth, {
      notifyVendorOwners: () => Promise.resolve(),
      notifyUser: () => Promise.resolve(),
    } as never);
    await db
      .insert(category)
      .values({ id: randomUUID(), slug: cat, namePt: 'Tap', nameEn: 'Tap', level: 1 });
  });
  afterAll(async () => close());

  // Open the connections first, or the requests start one after the other.
  const warm = () =>
    Promise.all(Array.from({ length: 10 }, () => db.execute(sql`select pg_sleep(0.05)`)));
  const publish = (token: string, n: number) =>
    catalog.createListing({ title: `Cadeira ${n}`, categorySlug: cat, priceCents: 100_00 }, token);
  const shops = (userId: string) =>
    db.select().from(vendorUser).where(eq(vendorUser.userId, userId));

  it('the first listings of a seller open one shop', async () => {
    const s = await signIn(auth, freshPhone());
    await warm();
    const all = await Promise.allSettled([1, 2, 3, 4].map((n) => publish(s.sessionToken, n)));
    expect(all.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(await shops(s.user.id)).toHaveLength(1);
  });

  it('publishing together does not go past the plan', async () => {
    const s = await signIn(auth, freshPhone());
    const limit = limitsFor(null, null).listingLimit!;
    await publish(s.sessionToken, 0);
    const vendorId = (await shops(s.user.id))[0]!.vendorId;
    await db.execute(sql`
      insert into product (id, vendor_id, category_id, slug, title_pt, status)
      select gen_random_uuid(), ${vendorId}, c.id, ${cat} || '-' || n || '-' || gen_random_uuid(), 'x', 'active'
      from category c, generate_series(1, ${limit - 2}) n where c.slug = ${cat}`);
    await warm();
    await Promise.allSettled([1, 2, 3, 4].map((n) => publish(s.sessionToken, n)));
    const active = await db
      .select({ id: product.id })
      .from(product)
      .where(and(eq(product.vendorId, vendorId), eq(product.status, 'active')));
    expect(active).toHaveLength(limit);
  });

  it('the first messages to a shop open one conversation', async () => {
    const seller = await signIn(auth, freshPhone());
    await publish(seller.sessionToken, 1);
    const slug = (await catalog.myShop(seller.sessionToken))!.slug;
    const buyer = await signIn(auth, freshPhone());
    await warm();
    await Promise.all(
      [1, 2, 3].map((n) =>
        messaging.start({ vendorSlug: slug, body: `Olá ${n}` }, buyer.sessionToken),
      ),
    );
    const rows = await db
      .select()
      .from(conversation)
      .where(eq(conversation.buyerUserId, buyer.user.id));
    expect(rows).toHaveLength(1);
  });

  // AUD-67: a favourite must show however many listings are newer.
  it('lists the asked listings, not a page of the newest', async () => {
    const s = await signIn(auth, freshPhone());
    const first = await publish(s.sessionToken, 1);
    const vendorId = (await shops(s.user.id))[0]!.vendorId;
    await db.execute(sql`
      insert into product (id, vendor_id, category_id, slug, title_pt, status, published_at)
      select gen_random_uuid(), ${vendorId}, c.id, ${cat} || '-n' || n, 'novo', 'active',
        now() + n * interval '1 second'
      from category c, generate_series(1, 60) n where c.slug = ${cat}`);
    const page = await catalog.listProducts('pt', { categorySlug: cat, limit: 48 });
    expect(page.items.map((i) => i.id)).not.toContain(first.id);
    const mine = await catalog.listProducts('pt', { ids: [first.id] });
    expect(mine.items.map((i) => i.id)).toEqual([first.id]);
    expect((await catalog.listProducts('pt', { ids: [] })).items).toEqual([]);
  });
});
