import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { category } from '../../db/schema/catalog.js';
import { referral } from '../../db/schema/referrals.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { freshPhone } from '../../test/session.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { AuthService } from './auth.service.js';

// GROW-08: an inviter earns a free highlight when the invited friend publishes.
describe.skipIf(!hasTestDb)('Convide e ganhe (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let auth: AuthService;
  let catalog: CatalogService;
  const cat = `ref-${randomUUID().slice(0, 8)}`;

  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    auth = new AuthService(db);
    const media = { storeDataUrl: () => Promise.resolve(randomUUID()) };
    const none = {} as never;
    catalog = new CatalogService(db, media as never, auth, none, none);
    await db
      .insert(category)
      .values({ id: randomUUID(), slug: cat, namePt: 'Ref', nameEn: 'Ref', level: 1 });
  });
  afterAll(async () => {
    await close();
  });

  async function join(code?: string) {
    const { challengeId, devCode } = await auth.requestOtp(freshPhone());
    return auth.verifyOtp(challengeId, devCode ?? '', code);
  }
  const publish = (token: string, n = 1) =>
    catalog.createListing(
      { title: `Cadeira de madeira ${n}`, categorySlug: cat, priceCents: 1_500_00, photos: [] },
      token,
    );
  const giftsOf = async (userId: string) => {
    const r = await db
      .select({ g: vendor.giftBoosts })
      .from(vendorUser)
      .innerJoin(vendor, eq(vendor.id, vendorUser.vendorId))
      .where(eq(vendorUser.userId, userId));
    return r[0]?.g ?? null;
  };

  it('rewards the inviter once, when the friend publishes the first listing', async () => {
    const inviter = await join();
    await publish(inviter.sessionToken); // inviter has a shop
    const code = inviter.user.id.replace(/-/g, '').slice(0, 8);
    const friend = await join(code);

    let s = await auth.referralSummary(inviter.sessionToken);
    expect(s).toMatchObject({ friends: 1, sellers: 0, highlights: 0 });
    expect(await giftsOf(inviter.user.id)).toBe(0);

    await publish(friend.sessionToken, 1);
    await publish(friend.sessionToken, 2); // a second listing earns nothing more
    expect(await giftsOf(inviter.user.id)).toBe(1);
    s = await auth.referralSummary(inviter.sessionToken);
    expect(s).toMatchObject({ friends: 1, sellers: 1, highlights: 1, pointsEarned: 0 });
  });

  it('keeps the reward until the inviter opens a shop', async () => {
    const inviter = await join();
    const friend = await join(inviter.user.id.replace(/-/g, '').slice(0, 8));
    await publish(friend.sessionToken);
    const row = (
      await db.select().from(referral).where(eq(referral.referredUserId, friend.user.id))
    )[0]!;
    expect(row.status).toBe('earned');

    await publish(inviter.sessionToken); // creates the inviter's shop
    expect(await giftsOf(inviter.user.id)).toBe(1);
  });
});
