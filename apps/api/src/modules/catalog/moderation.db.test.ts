import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { category, product } from '../../db/schema/catalog.js';
import { listingReport } from '../../db/schema/reports.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { signIn } from '../../test/session.js';
import { AuthService } from '../auth/auth.service.js';
import { CatalogService } from './catalog.service.js';
import { ModerationService } from './moderation.service.js';

// GROW-03: the team sees suspicious listings and takes them down for good.
describe.skipIf(!hasTestDb)('moderation alerts (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let auth: AuthService;
  let catalog: CatalogService;
  let moderation: ModerationService;
  const cat = `mod-${randomUUID().slice(0, 8)}`;

  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    auth = new AuthService(db);
    const media = { storeDataUrl: () => Promise.resolve(randomUUID()) };
    const none = {} as never;
    catalog = new CatalogService(db, media as never, auth, none, none);
    moderation = new ModerationService(db);
    await db
      .insert(category)
      .values({ id: randomUUID(), slug: cat, namePt: 'Mod', nameEn: 'Mod', level: 1 });
    process.env['LISTINGS_PER_DAY'] = '100';
  });
  afterAll(async () => {
    delete process.env['LISTINGS_PER_DAY'];
    await close();
  });

  it('flags a bait price and a reported listing; a suspension sticks', async () => {
    const { sessionToken } = await signIn(auth);
    for (let i = 0; i < 9; i++) {
      await catalog.createListing(
        { title: `Telemóvel normal ${i}`, categorySlug: cat, priceCents: 10_000_00, photos: [] },
        sessionToken,
      );
    }
    const bait = await catalog.createListing(
      {
        title: 'iPhone 15 Pro quase de graça',
        categorySlug: cat,
        priceCents: 1_000_00,
        photos: [],
      },
      sessionToken,
    );
    let alerts = await moderation.alerts();
    expect(alerts.find((a) => a.slug === bait.slug && a.kind === 'cheap')).toBeTruthy();

    await db.insert(listingReport).values({
      id: randomUUID(),
      productId: bait.id,
      productSlug: bait.slug,
      reason: 'fraud',
      status: 'open',
    });
    alerts = await moderation.alerts();
    expect(alerts.find((a) => a.slug === bait.slug && a.kind === 'reported')?.why).toMatch(
      /1 denúncia: fraud/,
    );

    await moderation.suspend(bait.slug);
    const row = (await db.select().from(product).where(eq(product.id, bait.id)))[0]!;
    expect(row.status).toBe('suspended');
    await expect(catalog.setListingStatus(bait.id, 'active', sessionToken)).rejects.toMatchObject({
      status: 403,
    });
    alerts = await moderation.alerts();
    expect(alerts.some((a) => a.slug === bait.slug)).toBe(false);
  });

  it('dismissing a price alert makes it go away', async () => {
    const { sessionToken } = await signIn(auth);
    const ok = await catalog.createListing(
      {
        title: 'Promoção verdadeira de fim de stock',
        categorySlug: cat,
        priceCents: 900_00,
        photos: [],
      },
      sessionToken,
    );
    expect((await moderation.alerts()).some((a) => a.slug === ok.slug)).toBe(true);
    await moderation.dismiss(ok.slug);
    expect((await moderation.alerts()).some((a) => a.slug === ok.slug)).toBe(false);
  });

  it('suggests a price from similar listings (GROW-06)', async () => {
    const hint = await catalog.priceHint(cat, 'Telemóvel Samsung novo');
    expect(hint).toMatchObject({ midCents: 10_000_00, lowCents: 10_000_00 });
    expect(hint!.count).toBeGreaterThanOrEqual(5);
    expect(await catalog.priceHint(cat, 'Bicicleta de montanha')).toBeNull();
  });
});
