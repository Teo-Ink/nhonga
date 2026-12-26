import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppConfig } from '../../config/config.schema.js';
import { category, product } from '../../db/schema/catalog.js';
import { appUser } from '../../db/schema/identity.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import { wallet, walletTransaction } from '../../db/schema/wallet.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import type { AuthService } from '../auth/auth.service.js';
import type { MediaService } from '../media/media.service.js';
import { BannersService } from './banners.service.js';

// AUD-56: banners past the free ones cost points, never more than there are.
describe.skipIf(!hasTestDb)('BannersService points (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let service: BannersService;

  beforeAll(() => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    const auth = { me: async (token: string) => ({ id: token }) } as unknown as AuthService;
    const values: Record<string, unknown> = { bannerFreeQuota: 0, bannerPointCost: 50 };
    const config = { get: (k: string) => values[k] } as unknown as ConfigService<AppConfig, true>;
    service = new BannersService(db, auth, {} as MediaService, config);
  });
  afterAll(async () => close());

  async function shop(points: number) {
    const token = randomUUID();
    const id = randomUUID();
    const productId = randomUUID();
    await db.insert(appUser).values({ id: token, displayName: 'B' });
    await db.insert(vendor).values({
      id,
      slug: `bn-${id.slice(0, 8)}`,
      legalName: 'B',
      displayName: 'B',
      vendorType: 'individual',
      status: 'active',
    });
    await db
      .insert(vendorUser)
      .values({ id: randomUUID(), vendorId: id, userId: token, role: 'owner' });
    await db.insert(wallet).values({ vendorId: id, points });
    const cat = (await db.select().from(category).orderBy(asc(category.slug)).limit(1))[0]!;
    await db.insert(product).values({
      id: productId,
      vendorId: id,
      categoryId: cat.id,
      slug: `bn-${productId.slice(0, 8)}`,
      titlePt: 'Mesa',
      status: 'active',
    });
    return { token, id, productId };
  }
  const points = async (id: string) =>
    (await db.select().from(wallet).where(eq(wallet.vendorId, id)))[0]!.points;

  it('five requests at once cannot spend more points than the shop has', async () => {
    const s = await shop(100);
    const done = await Promise.allSettled(
      Array.from({ length: 5 }, () => service.generate(s.token, { productId: s.productId })),
    );
    expect(done.filter((d) => d.status === 'fulfilled')).toHaveLength(2);
    expect(await points(s.id)).toBe(0);
  });

  it('gives the points back when the banner is not made', async () => {
    const s = await shop(100);
    const broken = service as unknown as { artDirection: () => Promise<never> };
    const original = broken.artDirection;
    broken.artDirection = async () => {
      throw new Error('boom');
    };
    await expect(service.generate(s.token, { productId: s.productId })).rejects.toThrow('boom');
    broken.artDirection = original;
    expect(await points(s.id)).toBe(100);
    const lines = await db
      .select()
      .from(walletTransaction)
      .where(eq(walletTransaction.vendorId, s.id));
    expect(lines.reduce((n, l) => n + l.points, 0)).toBe(0);
  });
});
