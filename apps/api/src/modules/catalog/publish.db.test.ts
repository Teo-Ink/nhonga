import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appUser, district, province } from '../../db/schema/identity.js';
import { category, product } from '../../db/schema/catalog.js';
import { eq } from 'drizzle-orm';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { signIn } from '../../test/session.js';
import { AuthService } from '../auth/auth.service.js';
import { CatalogService } from './catalog.service.js';

// P0-02: no anonymous listings; a daily ceiling per shop.
describe.skipIf(!hasTestDb)('CatalogService.createListing (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let auth: AuthService;
  let catalog: CatalogService;
  const slug = `teste-${randomUUID().slice(0, 8)}`;

  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    auth = new AuthService(db);
    const media = { storeDataUrl: () => Promise.resolve(randomUUID()) };
    const none = {} as never;
    catalog = new CatalogService(db, media as never, auth, none, none);
    await db.insert(category).values({
      id: randomUUID(),
      slug,
      namePt: 'Teste',
      nameEn: 'Test',
      level: 1,
    });
    process.env['LISTINGS_PER_DAY'] = '3';
  });
  afterAll(async () => {
    delete process.env['LISTINGS_PER_DAY'];
    await close();
  });

  const listing = (title: string) => ({
    title,
    categorySlug: slug,
    priceCents: 100_00,
    photos: [],
  });

  it('refuses a listing without a session', async () => {
    await expect(catalog.createListing(listing('Sem conta'), null)).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      catalog.createListing(listing('Sessão falsa'), 'not-a-token'),
    ).rejects.toMatchObject({
      status: 401,
    });
  });

  it('publishes under the seller’s own shop and stops at the daily limit', async () => {
    const { sessionToken } = await signIn(auth);
    for (let i = 1; i <= 3; i++) {
      await expect(
        catalog.createListing({ ...listing(`Anúncio ${i}`), shopName: 'Loja Teste' }, sessionToken),
      ).resolves.toMatchObject({ slug: expect.any(String) });
    }
    await expect(catalog.createListing(listing('Quarto'), sessionToken)).rejects.toMatchObject({
      status: 429,
    });
  });

  // UX-16: the ad carries the place its seller chose, and its attributes.
  it('stores the chosen district and the cleaned attributes', async () => {
    const { sessionToken } = await signIn(auth);
    const code = `T${randomUUID().slice(0, 5)}`;
    const d = { id: randomUUID(), name: `Distrito ${code}` };
    await db.insert(province).values({ code, name: `Província ${code}` });
    await db.insert(district).values({ id: d.id, provinceCode: code, name: d.name });
    const made = await catalog.createListing(
      {
        ...listing('Sofá de três lugares'),
        districtId: d.id,
        attributes: { Estado: ' Usado ', Negociável: 'Sim', vazio: '   ' },
      },
      sessionToken,
    );
    const row = (await db.select().from(product).where(eq(product.id, made.id)))[0]!;
    expect(row.districtId).toBe(d.id);
    expect(row.attributes).toEqual({ Estado: 'Usado', Negociável: 'Sim' });
    const found = await catalog.listProducts('pt', { district: d.id, categorySlug: slug });
    expect(found.items.map((i) => i.id)).toContain(made.id);
    expect(found.items.find((i) => i.id === made.id)?.location).toBe(d.name);
  });

  // TRUST-01: the IMEI is kept, and never leaves with the listing.
  it('keeps the IMEI out of everything public', async () => {
    const { sessionToken } = await signIn(auth);
    const made = await catalog.createListing(
      {
        ...listing('Telemóvel com IMEI'),
        attributes: { marca: 'Samsung', imei: '490154203237518' },
      },
      sessionToken,
    );
    const row = (await db.select().from(product).where(eq(product.id, made.id)))[0]!;
    expect(row.imei).toBe('490154203237518');
    const seen = await catalog.getProduct(made.slug, 'pt');
    expect(seen.imeiOnFile).toBe(true);
    expect(JSON.stringify(seen)).not.toContain('490154203237518');
  });

  it('refuses a district that does not exist', async () => {
    const { sessionToken } = await signIn(auth);
    await expect(
      catalog.createListing({ ...listing('Lugar errado'), districtId: randomUUID() }, sessionToken),
    ).rejects.toMatchObject({ status: 400 });
  });

  // AUTH-10: buyers reach sellers by phone, so an account opened with Google or
  // Facebook must confirm a number before its first listing.
  it('asks an account without a phone to confirm one, then publishes', async () => {
    const userId = randomUUID();
    await db.insert(appUser).values({ id: userId, phoneE164: null, displayName: 'Ana' });
    const session = await auth.issueSession({
      id: userId,
      phoneE164: null,
      displayName: 'Ana',
      email: null,
      phoneVerified: false,
      providers: ['google'],
    });
    await expect(
      catalog.createListing(listing('Sem número'), session.sessionToken),
    ).rejects.toMatchObject({ status: 403, response: { code: 'phone_required' } });

    const phone = `84${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
    const { challengeId, devCode } = await auth.requestPhoneLink(session.sessionToken, phone);
    await auth.verifyPhoneLink(session.sessionToken, challengeId, devCode ?? '');
    await expect(
      catalog.createListing(listing('Com número'), session.sessionToken),
    ).resolves.toMatchObject({ slug: expect.any(String) });
  });
});
