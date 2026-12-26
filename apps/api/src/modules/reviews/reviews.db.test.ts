import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appUser } from '../../db/schema/identity.js';
import { review } from '../../db/schema/reviews.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import { ReviewsService } from './reviews.service.js';

describe.skipIf(!hasTestDb)('ReviewsService (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let service: ReviewsService;
  const shop = randomUUID();
  const owner = randomUUID();
  const buyer = randomUUID();

  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    service = new ReviewsService(db, {
      notifyVendorOwners: async () => undefined,
    } as unknown as NotificationsService);
    await db.insert(appUser).values([
      { id: owner, displayName: 'Dona' },
      { id: buyer, displayName: 'Cliente' },
    ]);
    await db.insert(vendor).values({
      id: shop,
      slug: `rv-${shop.slice(0, 8)}`,
      legalName: 'R',
      displayName: 'R',
      vendorType: 'individual',
      status: 'active',
    });
    await db
      .insert(vendorUser)
      .values({ id: randomUUID(), vendorId: shop, userId: owner, role: 'owner' });
  });
  afterAll(async () => close());

  it('does not let sellers rate their own shop (AUD-57)', async () => {
    await expect(service.create(shop, owner, 'Dona', { rating: 5 })).rejects.toMatchObject({
      code: 'own_shop',
    });
    expect(await db.select().from(review).where(eq(review.vendorId, shop))).toHaveLength(0);
  });

  it('takes a rating from someone else', async () => {
    await service.create(shop, buyer, 'Cliente', { rating: 4 });
    expect((await service.list(shop)).summary).toEqual({ ratingAvg: 4, ratingCount: 1 });
  });
});
