import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { category, product } from '../../db/schema/catalog.js';
import { appUser } from '../../db/schema/identity.js';
import { promotionPlan } from '../../db/schema/promotions.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import { wallet, walletTransaction } from '../../db/schema/wallet.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import type { AuthService } from '../auth/auth.service.js';
import { PromotionsService } from '../promotions/promotions.service.js';
import { aiVisibilityPriceCents, periodPriceCents, planByCode } from '../subscriptions/plans.js';
import { WalletService } from './wallet.service.js';

const DAY = 86_400_000;
const daysLeft = (d: Date | null | undefined): number =>
  d ? Math.round((d.getTime() - Date.now()) / DAY) : 0;

// AUD-51: what a wallet purchase takes and what it gives are one operation.
describe.skipIf(!hasTestDb)('wallet purchases (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let service: WalletService;
  const PRO = periodPriceCents(planByCode('pro_loja')!, 1)!;
  const AI = aiVisibilityPriceCents(1)!;
  const planCode = `teste-${randomUUID().slice(0, 8)}`;

  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    // The token is the user id: signing in is not what is tested here.
    const auth = { me: async (token: string) => ({ id: token }) } as unknown as AuthService;
    service = new WalletService(db, auth, new PromotionsService(db));
    await db.insert(promotionPlan).values({
      code: planCode,
      namePt: 'Teste',
      nameEn: 'Test',
      kind: 'feature',
      priceCents: 10_000,
      durationDays: 7,
    });
  });
  afterAll(async () => {
    await db.update(promotionPlan).set({ isActive: false }).where(eq(promotionPlan.code, planCode));
    await close();
  });

  async function shop(balanceCents: number): Promise<{ token: string; id: string }> {
    const token = randomUUID();
    const id = randomUUID();
    await db.insert(appUser).values({ id: token, displayName: 'W' });
    await db.insert(vendor).values({
      id,
      slug: `wp-${id.slice(0, 8)}`,
      legalName: 'W',
      displayName: 'W',
      vendorType: 'individual',
      status: 'active',
    });
    await db
      .insert(vendorUser)
      .values({ id: randomUUID(), vendorId: id, userId: token, role: 'owner' });
    await db.insert(wallet).values({ vendorId: id, balanceCents });
    return { token, id };
  }
  const listing = async (vendorId: string): Promise<string> => {
    const cat = (await db.select().from(category).orderBy(asc(category.slug)).limit(1))[0]!;
    const id = randomUUID();
    await db.insert(product).values({
      id,
      vendorId,
      categoryId: cat.id,
      slug: `wp-${id.slice(0, 8)}`,
      titlePt: 'Mesa',
      status: 'active',
    });
    return id;
  };
  const vendorRow = async (id: string) =>
    (await db.select().from(vendor).where(eq(vendor.id, id)))[0]!;
  const balance = async (id: string) =>
    Number((await db.select().from(wallet).where(eq(wallet.vendorId, id)))[0]!.balanceCents);
  const lines = (id: string) =>
    db.select().from(walletTransaction).where(eq(walletTransaction.vendorId, id));
  const times = <T>(n: number, f: () => Promise<T>) =>
    Promise.allSettled(Array.from({ length: n }, f));

  it('five Pro months bought at once give five months', async () => {
    const s = await shop(PRO * 5);
    const r = await times(5, () => service.subscribePro(s.token, 'pro_loja', 1, true));
    expect(r.every((x) => x.status === 'fulfilled')).toBe(true);
    const v = await vendorRow(s.id);
    expect(daysLeft(v.proUntil)).toBe(150);
    expect(v.boostCredits).toBe(planByCode('pro_loja')!.monthlyBoosts * 5);
    expect(await balance(s.id)).toBe(0);
    expect(await lines(s.id)).toHaveLength(5);
  });

  it('five AI visibility months bought at once give five months', async () => {
    const s = await shop(AI * 5);
    await times(5, () => service.buyAiVisibility(s.token, 1, true));
    expect(daysLeft((await vendorRow(s.id)).aiUnlimitedUntil)).toBe(150);
    expect(await balance(s.id)).toBe(0);
  });

  it('balance for one purchase pays for one, however many are tried', async () => {
    const s = await shop(PRO);
    const r = await times(6, () => service.subscribePro(s.token, 'pro_loja', 1, true));
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(daysLeft((await vendorRow(s.id)).proUntil)).toBe(30);
    expect(await balance(s.id)).toBe(0);
    expect(await lines(s.id)).toHaveLength(1);
  });

  it('a second highlight adds its days, also when both are bought at once', async () => {
    const s = await shop(30_000);
    const id = await listing(s.id);
    await times(2, () => service.boost(s.token, id, planCode, true));
    await service.boost(s.token, id, planCode, true);
    const p = (await db.select().from(product).where(eq(product.id, id)))[0]!;
    expect(daysLeft(p.featuredUntil)).toBe(21);
    expect(await balance(s.id)).toBe(0);
  });

  it('takes no money when the highlight cannot be delivered', async () => {
    const s = await shop(30_000);
    const id = await listing(s.id);
    const promotions = new PromotionsService(db);
    promotions.applyToProduct = async () => {
      throw new Error('database went away');
    };
    const auth = { me: async (token: string) => ({ id: token }) } as unknown as AuthService;
    const broken = new WalletService(db, auth, promotions);
    await expect(broken.boost(s.token, id, planCode, true)).rejects.toThrow('went away');
    expect(await balance(s.id)).toBe(30_000);
    expect(await lines(s.id)).toHaveLength(0);
  });
});
