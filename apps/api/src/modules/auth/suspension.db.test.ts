import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { category, product, productImage } from '../../db/schema/catalog.js';
import { appUser } from '../../db/schema/identity.js';
import { staffMember } from '../../db/schema/staff.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { freshPhone, signIn } from '../../test/session.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { MessagingService } from '../messaging/messaging.service.js';
import { ProfileService } from '../profile/profile.service.js';
import { AuthService } from './auth.service.js';

// The pre-production pass of 27 December: codes asked for at the same moment
// (AUD-60), taking a seller off the site (AUD-62), and what an edit may change
// (AUD-63).
describe.skipIf(!hasTestDb)('Sellers, codes and edits (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let auth: AuthService;
  let catalog: CatalogService;
  let profile: ProfileService;
  let messaging: MessagingService;
  const cat = `sus-${randomUUID().slice(0, 8)}`;
  let cars: string;

  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    auth = new AuthService(db);
    const none = {} as never;
    const media = { storeDataUrl: () => Promise.resolve(randomUUID()) };
    catalog = new CatalogService(db, media as never, auth, none, none);
    profile = new ProfileService(db, auth);
    messaging = new MessagingService(db, auth, {
      notifyVendorOwners: () => Promise.resolve(),
      notifyUser: () => Promise.resolve(),
    } as never);
    await db
      .insert(category)
      .values({ id: randomUUID(), slug: cat, namePt: 'Sus', nameEn: 'Sus', level: 1 });
    const root = (await db.select().from(category).where(eq(category.slug, 'viaturas')))[0];
    if (!root) {
      await db.insert(category).values({
        id: randomUUID(),
        slug: 'viaturas',
        namePt: 'Viaturas',
        nameEn: 'Vehicles',
        level: 1,
      });
    }
    cars = 'viaturas';
  });
  afterAll(async () => close());

  const publish = (token: string, n: number, categorySlug = cat, photos: string[] = []) =>
    catalog.createListing(
      { title: `Mesa de jantar ${n}`, categorySlug, priceCents: 100_00, photos },
      token,
    );
  const PHOTO = `data:image/jpeg;base64,${Buffer.from('x').toString('base64')}`;
  const photosOf = async (id: string) =>
    (
      await db
        .select({ k: productImage.s3Key })
        .from(productImage)
        .where(eq(productImage.productId, id))
        .orderBy(productImage.sortOrder)
    ).map((r) => r.k);

  it('ten codes asked for at the same moment send one', async () => {
    const phone = freshPhone();
    // Open the connections first, or they start one after the other.
    await Promise.all(Array.from({ length: 10 }, () => db.execute(sql`select pg_sleep(0.05)`)));
    const all = await Promise.allSettled(Array.from({ length: 10 }, () => auth.requestOtp(phone)));
    expect(all.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('a suspended seller leaves the site and cannot come back in', async () => {
    const phone = freshPhone();
    const s = await signIn(auth, phone);
    const buyer = (await signIn(auth, freshPhone())).sessionToken;
    const made = await publish(s.sessionToken, 1);
    const shop = (await catalog.myShop(s.sessionToken))!.slug;

    await profile.suspendShop(shop, 'Burla confirmada');
    const row = async () => (await db.select().from(product).where(eq(product.id, made.id)))[0]!;
    expect((await row()).status).toBe('archived');
    expect(await catalog.getShop(shop)).toBeNull();
    await expect(catalog.revealContact({ vendorSlug: shop })).rejects.toMatchObject({
      status: 404,
    });
    await expect(messaging.start({ vendorSlug: shop, body: 'Olá' }, buyer)).rejects.toThrow();
    await expect(auth.requireUserId(s.sessionToken)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    await db.execute(sql`
      update otp_challenge set created_at = created_at - interval '1 hour'
      where phone_e164 like ${`%${phone.slice(-9)}`}`);
    await expect(signIn(auth, phone)).rejects.toMatchObject({ code: 'not_allowed' });

    await profile.restoreShop(shop);
    expect(await catalog.getShop(shop)).not.toBeNull();
    expect((await row()).status).toBe('archived');
    await expect(profile.restoreShop(shop)).rejects.toMatchObject({ status: 409 });
    await expect(profile.suspendShop('nao-existe', 'Burla')).rejects.toMatchObject({ status: 404 });
  });

  it('a session opened before the account was suspended stops working', async () => {
    const s = await signIn(auth, freshPhone());
    await db.update(appUser).set({ status: 'suspended' }).where(eq(appUser.id, s.user.id));
    await expect(auth.requireUserId(s.sessionToken)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
  });

  it('the team cannot suspend one of its own by mistake', async () => {
    const s = await signIn(auth, freshPhone());
    await publish(s.sessionToken, 1);
    const shop = (await catalog.myShop(s.sessionToken))!.slug;
    await db.insert(staffMember).values({ userId: s.user.id, role: 'support' });
    await expect(profile.suspendShop(shop, 'Engano')).rejects.toMatchObject({ status: 409 });
    expect(await catalog.getShop(shop)).not.toBeNull();
    await db.delete(staffMember).where(eq(staffMember.userId, s.user.id));
  });

  it('an edit keeps only the listing’s own photos', async () => {
    const { sessionToken } = await signIn(auth, freshPhone());
    const made = await publish(sessionToken, 1, cat, [PHOTO, PHOTO]);
    const [a, b] = await photosOf(made.id);
    await catalog.updateListing(
      made.id,
      { photos: [`https://nhonga.co.mz${b}`, 'https://mau.example/x.jpg', a!] },
      sessionToken,
    );
    expect(await photosOf(made.id)).toEqual([b, a]);
    await catalog.updateListing(made.id, { photos: ['https://mau.example/x.jpg'] }, sessionToken);
    expect((await photosOf(made.id))[0]).toMatch(/^\/ph\?/);
  });

  it('an edit cannot go past the plan: photos, or a third car', async () => {
    const { sessionToken } = await signIn(auth, freshPhone());
    const made = await publish(sessionToken, 1);
    await expect(
      catalog.updateListing(made.id, { photos: Array(9).fill(PHOTO) }, sessionToken),
    ).rejects.toMatchObject({ response: { code: 'photo_limit' } });
    await publish(sessionToken, 2, cars);
    const car = await publish(sessionToken, 3, cars);
    await expect(
      catalog.updateListing(made.id, { categorySlug: cars }, sessionToken),
    ).rejects.toMatchObject({ response: { code: 'category_limit' } });
    // One already there is still free to change.
    await expect(
      catalog.updateListing(car.id, { categorySlug: cars, title: 'Toyota Hilux' }, sessionToken),
    ).resolves.toBeTruthy();
  });
});
