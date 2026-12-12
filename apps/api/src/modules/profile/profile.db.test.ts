import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appUser, district, province } from '../../db/schema/identity.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { AuthError, type AuthService, toAuthUser } from '../auth/auth.service.js';
import { ProfileService, mzMobileDigits } from './profile.service.js';

describe('mzMobileDigits', () => {
  it('accepts the common spellings of a Mozambican mobile and nothing else', () => {
    expect(mzMobileDigits('84 123 4567')).toBe('258841234567');
    expect(mzMobileDigits('+258 84-123-4567')).toBe('258841234567');
    expect(mzMobileDigits('00258841234567')).toBe('258841234567');
    expect(mzMobileDigits('21 123 456')).toBeNull(); // landline
    expect(mzMobileDigits('81 123 4567')).toBeNull(); // not a mobile prefix
    expect(mzMobileDigits('abc')).toBeNull();
  });
});

describe.skipIf(!hasTestDb)('ProfileService (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let service: ProfileService;
  beforeAll(() => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    // The token is the user id: enough to stand in for the session lookup.
    const auth = {
      me: async (token: string | null) => {
        const u = token
          ? (await db.select().from(appUser).where(eq(appUser.id, token)).limit(1))[0]
          : undefined;
        if (!u) throw new AuthError('unauthenticated', 'Sessão inválida.');
        return toAuthUser(u, []);
      },
    } as unknown as AuthService;
    service = new ProfileService(db, auth);
  });
  afterAll(async () => close());

  const mkUser = async (email: string | null = null) => {
    const id = randomUUID();
    const n = String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
    await db.insert(appUser).values({
      id,
      phoneE164: `+25884${n}`,
      phoneVerifiedAt: new Date(),
      displayName: 'Antes',
      email,
    });
    return id;
  };
  const mkShop = async (userId: string, role = 'owner') => {
    const id = randomUUID();
    await db.insert(vendor).values({
      id,
      slug: `perf-${id.slice(0, 8)}`,
      legalName: 'Loja',
      displayName: 'Loja antiga',
      vendorType: 'individual',
      status: 'active',
    });
    await db.insert(vendorUser).values({ id: randomUUID(), vendorId: id, userId, role });
    return id;
  };

  it('needs a session', async () => {
    await expect(service.get(null)).rejects.toMatchObject({ status: 401 });
    await expect(service.updateUser(null, { displayName: 'X Y' })).rejects.toMatchObject({
      status: 401,
    });
  });

  it('changes the name and e-mail of the account, and only those', async () => {
    const id = await mkUser();
    const before = (await db.select().from(appUser).where(eq(appUser.id, id)))[0]!;
    const mail = `Ana.${id.slice(0, 6)}@Example.com`;
    const out = await service.updateUser(id, { displayName: '  Ana   Maria ', email: mail });
    expect(out.displayName).toBe('Ana Maria');
    expect(out.email).toBe(mail.toLowerCase());
    expect(out.phoneE164).toBe(before.phoneE164);

    await expect(service.updateUser(id, { displayName: 'A' })).rejects.toMatchObject({
      status: 400,
    });
    await expect(service.updateUser(id, { email: 'não-é-email' })).rejects.toMatchObject({
      status: 400,
    });
    expect((await service.updateUser(id, { email: '' })).email).toBeNull();
  });

  it('refuses an e-mail that belongs to another account', async () => {
    const mail = `dono.${randomUUID().slice(0, 8)}@example.com`;
    await mkUser(mail);
    const other = await mkUser();
    await expect(service.updateUser(other, { email: mail.toUpperCase() })).rejects.toMatchObject({
      status: 409,
    });
  });

  it('a buyer has no shop to edit', async () => {
    const id = await mkUser();
    expect((await service.get(id)).shop).toBeNull();
    await expect(service.updateShop(id, { displayName: 'Loja' })).rejects.toMatchObject({
      status: 404,
    });
  });

  it('a seller edits the shop, and only their own', async () => {
    const owner = await mkUser();
    const shopId = await mkShop(owner);
    const stranger = await mkUser();
    const otherShop = await mkShop(stranger);

    const code = `T${randomUUID().slice(0, 2).toUpperCase()}`;
    await db
      .insert(province)
      .values({ code, name: `Prov ${code}` } as typeof province.$inferInsert)
      .onConflictDoNothing();
    // The province code has two random characters, so a database that is kept
    // between runs sees the same code again; the district name must not repeat.
    const distId = randomUUID();
    const distName = `Moatize ${distId.slice(0, 6)}`;
    await db.insert(district).values({ id: distId, provinceCode: code, name: distName });

    const out = await service.updateShop(owner, {
      displayName: 'Auto Volante',
      districtId: distId,
      whatsapp: '84 123 4567',
      contactPhone: '',
      showPhone: false,
    });
    expect(out).toMatchObject({
      displayName: 'Auto Volante',
      districtId: distId,
      districtName: distName,
      whatsapp: '258841234567',
      contactPhone: null,
      showPhone: false,
      showWhatsapp: true,
    });
    // The address people already shared does not move.
    expect(out.slug).toBe(`perf-${shopId.slice(0, 8)}`);
    // The other seller's shop is untouched.
    const o = (await db.select().from(vendor).where(eq(vendor.id, otherShop)))[0]!;
    expect(o.displayName).toBe('Loja antiga');

    await expect(service.updateShop(owner, { whatsapp: '12345' })).rejects.toMatchObject({
      status: 400,
    });
    await expect(service.updateShop(owner, { districtId: randomUUID() })).rejects.toMatchObject({
      status: 400,
    });
  });

  it('staff without the owner or manager role cannot edit the shop', async () => {
    const staff = await mkUser();
    await mkShop(staff, 'staff');
    await expect(service.updateShop(staff, { displayName: 'Outra' })).rejects.toMatchObject({
      status: 403,
    });
  });

  it('runs the verified-selo flow: ask, decline with a reason, ask again, approve', async () => {
    const owner = await mkUser();
    const shopId = await mkShop(owner);
    await db.update(vendor).set({ status: 'pending_kyc' }).where(eq(vendor.id, shopId));
    const slug = (await db.select().from(vendor).where(eq(vendor.id, shopId)))[0]!.slug;

    expect((await service.get(owner)).shop?.verification.state).toBe('none');
    expect((await service.requestVerification(owner)).verification.state).toBe('requested');
    expect((await service.verificationRequests()).some((r) => r.slug === slug)).toBe(true);

    const declined = await service.decideVerification(null, slug, false, 'Envie foto do BI.');
    expect(declined.verification).toEqual({ state: 'declined', reason: 'Envie foto do BI.' });
    expect((await service.verificationRequests()).some((r) => r.slug === slug)).toBe(false);

    expect((await service.requestVerification(owner)).verification.state).toBe('requested');
    const approved = await service.decideVerification(owner, slug, true);
    expect(approved.verification.state).toBe('verified');
    const row = (await db.select().from(vendor).where(eq(vendor.id, shopId)))[0]!;
    expect(row.status).toBe('active');
    expect(row.kycReviewedBy).toBe(owner);
    expect(row.verificationRequestedAt).toBeNull();
  });

  it('does not let a suspended shop ask for the selo', async () => {
    const owner = await mkUser();
    const shopId = await mkShop(owner);
    await db.update(vendor).set({ status: 'suspended' }).where(eq(vendor.id, shopId));
    await expect(service.requestVerification(owner)).rejects.toMatchObject({ status: 409 });
  });
});
