import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appUser } from '../../db/schema/identity.js';
import { conversation, message } from '../../db/schema/messaging.js';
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

  it('a stranger who never dealt with the shop cannot rate it (SEC-23)', async () => {
    await expect(service.create(shop, buyer, 'Cliente', { rating: 1 })).rejects.toMatchObject({
      code: 'no_contact',
    });
    expect(await db.select().from(review).where(eq(review.vendorId, shop))).toHaveLength(0);
  });

  it('takes a rating from someone who wrote to the shop, and lets them change it', async () => {
    const talk = randomUUID();
    await db.insert(conversation).values({ id: talk, vendorId: shop, buyerUserId: buyer });
    // The shop writing first is not the buyer dealing with it.
    await db
      .insert(message)
      .values({ id: randomUUID(), conversationId: talk, senderUserId: owner, body: 'Olá' });
    await expect(service.create(shop, buyer, 'Cliente', { rating: 4 })).rejects.toMatchObject({
      code: 'no_contact',
    });
    await db
      .insert(message)
      .values({ id: randomUUID(), conversationId: talk, senderUserId: buyer, body: 'Ainda tem?' });
    await service.create(shop, buyer, 'Cliente', { rating: 4 });
    expect((await service.list(shop)).summary).toEqual({ ratingAvg: 4, ratingCount: 1 });
    await service.create(shop, buyer, 'Cliente', { rating: 5, comment: 'Correu bem' });
    expect((await service.list(shop)).summary).toEqual({ ratingAvg: 5, ratingCount: 1 });
  });

  it('the team removes a review: it leaves the page and the average, and stays removed', async () => {
    const [mine] = await service.recent();
    expect(mine).toMatchObject({ author: 'Cliente', rating: 5, shop: 'R' });
    await service.remove(mine!.id);
    expect((await service.list(shop)).summary).toEqual({ ratingAvg: null, ratingCount: 0 });
    const [v] = await db.select().from(vendor).where(eq(vendor.id, shop));
    expect(v?.ratingCount).toBe(0);
    await expect(service.remove(mine!.id)).rejects.toMatchObject({ code: 'not_found' });
    // Writing it again does not bring it back.
    await service
      .create(shop, buyer, 'Cliente', { rating: 5, comment: 'De novo' })
      .catch(() => null);
    expect((await service.list(shop)).summary.ratingCount).toBe(0);
  });
});
