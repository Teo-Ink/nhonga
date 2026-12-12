import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { category, product } from '../../db/schema/catalog.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import { wallet } from '../../db/schema/wallet.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { signIn } from '../../test/session.js';
import { AuthService } from '../auth/auth.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { WalletService } from '../wallet/wallet.service.js';
import { FoundersService } from './founders.service.js';

// PRO-01: free limits, the three paid plans, and the highlights they include.
describe.skipIf(!hasTestDb)('Nhonga Pro limits and subscription (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let auth: AuthService;
  let catalog: CatalogService;
  let walletSvc: WalletService;
  const slug = `teste-${randomUUID().slice(0, 8)}`;

  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    auth = new AuthService(db);
    const media = { storeDataUrl: () => Promise.resolve(randomUUID()) };
    const none = {} as never;
    catalog = new CatalogService(db, media as never, auth, none, none);
    const promotions = {
      planFor: (code: string) =>
        Promise.resolve({
          code,
          name: 'Destaque',
          kind: 'feature' as const,
          priceCents: 15_000,
          durationDays: 7,
        }),
      applyToProduct: () => Promise.resolve({ planName: 'Destaque', endsAt: new Date() }),
    };
    // Real payments: balance can only be spent, never credited for free.
    const config = { get: () => 'live' };
    walletSvc = new WalletService(db, auth, promotions as never, config as never);
    await db
      .insert(category)
      .values([
        { id: randomUUID(), slug, namePt: 'Teste', nameEn: 'Test', level: 1 },
        { id: randomUUID(), slug: 'viaturas', namePt: 'Viaturas', nameEn: 'Vehicles', level: 1 },
      ])
      .onConflictDoNothing();
    process.env['LISTINGS_PER_DAY'] = '100';
  });
  afterAll(async () => {
    delete process.env['LISTINGS_PER_DAY'];
    await close();
  });

  const post = (token: string, categorySlug: string, n: number) =>
    catalog.createListing(
      { title: `Anúncio ${categorySlug} ${n}`, categorySlug, priceCents: 100_00, photos: [] },
      token,
    );

  async function shopOf(userId: string): Promise<string> {
    const row = (
      await db
        .select({ id: vendorUser.vendorId })
        .from(vendorUser)
        .where(eq(vendorUser.userId, userId))
        .limit(1)
    )[0];
    return row!.id;
  }

  it('lets a free seller post 10 listings, 2 of them in Vehicles', async () => {
    const { sessionToken } = await signIn(auth);
    await post(sessionToken, 'viaturas', 1);
    await post(sessionToken, 'viaturas', 2);
    await expect(post(sessionToken, 'viaturas', 3)).rejects.toMatchObject({
      status: 403,
      response: { code: 'category_limit' },
    });
    for (let i = 3; i <= 10; i++) await post(sessionToken, slug, i);
    await expect(post(sessionToken, slug, 11)).rejects.toMatchObject({
      status: 403,
      response: { code: 'listing_limit' },
    });
  });

  it('refuses more photos than the plan accepts', async () => {
    const { sessionToken } = await signIn(auth);
    const photos = Array.from({ length: 9 }, () => 'data:image/png;base64,AAAA');
    await expect(
      catalog.createListing(
        { title: 'Muitas fotografias', categorySlug: slug, priceCents: 1, photos },
        sessionToken,
      ),
    ).rejects.toMatchObject({ status: 403, response: { code: 'photo_limit' } });
  });

  it('sells a plan from the wallet balance and lifts the limits', async () => {
    const { sessionToken } = await signIn(auth);
    await post(sessionToken, 'viaturas', 1);
    await post(sessionToken, 'viaturas', 2);
    const vendorId = await shopOf((await auth.me(sessionToken)).id);

    // No balance: nothing is sold.
    await expect(walletSvc.subscribePro(sessionToken, 'pro_basico', 1)).rejects.toMatchObject({
      status: 400,
    });
    await expect(walletSvc.subscribePro(sessionToken, 'pro_basico', 2)).rejects.toMatchObject({
      status: 400,
    });

    await db
      .insert(wallet)
      .values({ vendorId, balanceCents: 60_000 })
      .onConflictDoUpdate({ target: wallet.vendorId, set: { balanceCents: 60_000 } });
    const view = await walletSvc.subscribePro(sessionToken, 'pro_basico', 1);
    expect(view).toMatchObject({
      isPro: true,
      proPlan: 'pro_basico',
      boostCredits: 2,
      balanceCents: 10_000,
      listingLimit: 50,
      restrictedLimit: 5,
    });

    // The third vehicle is now allowed.
    const third = await post(sessionToken, 'viaturas', 3);

    // An included highlight is used before balance.
    const p = (
      await db.select({ id: product.id }).from(product).where(eq(product.slug, third.slug))
    )[0];
    const boosted = await walletSvc.boost(sessionToken, p!.id, 'destaque');
    expect(boosted.wallet).toMatchObject({ boostCredits: 1, balanceCents: 10_000 });
  });

  it('pauses nothing but applies the free limits once the grace period is over', async () => {
    const { sessionToken } = await signIn(auth);
    await post(sessionToken, 'viaturas', 1);
    const vendorId = await shopOf((await auth.me(sessionToken)).id);
    await db
      .update(vendor)
      .set({ proPlan: 'pro_stand', proUntil: new Date(Date.now() - 30 * 86_400_000) })
      .where(eq(vendor.id, vendorId));
    await post(sessionToken, 'viaturas', 2);
    await expect(post(sessionToken, 'viaturas', 3)).rejects.toMatchObject({ status: 403 });
    expect(await walletSvc.get(sessionToken)).toMatchObject({ isPro: false, proPlan: null });
  });

  it('imports a catalogue row by row and stops at the plan limit (GROW-07)', async () => {
    const { sessionToken } = await signIn(auth);
    const rows = Array.from({ length: 12 }, (_, n) => ({
      title: `Importado ${n + 1}`,
      category: slug,
      priceCents: 50_00,
    }));
    rows[1] = { ...rows[1]!, category: 'nao-existe' };
    const out = await catalog.importListings(rows, sessionToken);
    expect(out.results).toHaveLength(12);
    expect(out.results[1]).toMatchObject({ ok: false, error: 'Escolha uma categoria da lista.' });
    // Free plan: 10 active listings. Row 2 failed, so rows 1, 3-11 make ten.
    expect(out.created).toBe(10);
    expect(out.results[11]).toMatchObject({ ok: false });
    expect(out.results[11]!.error).toMatch(/limite/);
  });

  it('gives founder numbers in order, once per shop, with Pro Loja (GROW-09)', async () => {
    const founders = new FoundersService(db, auth);
    const a = await signIn(auth);
    const none = await founders.status(a.sessionToken);
    expect(none.refusal).toBe('no_listing');
    await expect(founders.claim(a.sessionToken)).rejects.toMatchObject({ status: 404 });

    await post(a.sessionToken, slug, 900);
    const before = (await founders.status(a.sessionToken)).taken;
    const got = await founders.claim(a.sessionToken);
    expect(got.mine).toBe(before + 1);
    expect(got.refusal).toBe('already');
    await expect(founders.claim(a.sessionToken)).rejects.toMatchObject({ status: 409 });

    const shop = (
      await db
        .select()
        .from(vendor)
        .where(eq(vendor.id, await shopOf(a.user.id)))
    )[0]!;
    expect(shop.proPlan).toBe('pro_loja');
    expect(shop.proUntil!.getTime()).toBeGreaterThan(Date.now() + 89 * 86_400_000);
    expect(shop.boostCredits).toBeGreaterThanOrEqual(10);

    process.env['FOUNDER_SLOTS'] = String(before + 1);
    const b = await signIn(auth);
    await post(b.sessionToken, slug, 901);
    await expect(founders.claim(b.sessionToken)).rejects.toMatchObject({
      status: 409,
      response: { code: 'full' },
    });
    delete process.env['FOUNDER_SLOTS'];
  });
});
