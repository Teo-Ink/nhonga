import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { category, product, productVariant } from '../../db/schema/catalog.js';
import { appUser } from '../../db/schema/identity.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import { aiAppearance, priceOffer } from '../../db/schema/deals.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { AssistantError } from '../assistant/assistant.service.js';
import { DealsService } from './deals.service.js';
import { monthKey } from './deals-rules.js';

// AI-08 against Postgres: the free-appearance limit of the Modo IA top 5 and
// the offer → answer → private price round trip. The AI and the catalogue
// ranking are stubbed; the counting, limits and offers are real.
describe.skipIf(!hasTestDb)('Modo IA top and price offers (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let deals: DealsService;
  const tag = randomUUID().slice(0, 8);
  const notes: Array<{ to: string; title: string }> = [];
  const smsSent: Array<{ to: string; text: string }> = [];
  const sellerPhone = `+25884${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const buyer2 = randomUUID();
  let aiFails: Error | null = null;
  const users = new Map<string, string>(); // token → user id
  const ids = {
    free: randomUUID(),
    pro: randomUUID(),
    seller: randomUUID(),
    buyer: randomUUID(),
    p1: randomUUID(),
    p2: randomUUID(),
    p3: randomUUID(),
  };
  let ranked: Array<{ id: string; vendor: { id: string } }> = [];

  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    const catId = randomUUID();
    await db
      .insert(category)
      .values({ id: catId, slug: `dl-${tag}`, namePt: 'C', nameEn: 'C', level: 1 });
    const shop = (id: string, extra: Partial<typeof vendor.$inferInsert> = {}) => ({
      id,
      slug: `dl-${id.slice(0, 8)}`,
      legalName: 'Loja',
      displayName: id === ids.free ? 'Casa Bilene' : 'Loja Pro',
      vendorType: 'individual' as const,
      status: 'active' as const,
      ...extra,
    });
    await db
      .insert(vendor)
      .values([
        shop(ids.free),
        shop(ids.pro, { proUntil: new Date(Date.now() + 86_400_000), proPlan: 'pro_basico' }),
      ]);
    await db.insert(appUser).values([
      { id: ids.seller, phoneE164: sellerPhone, displayName: 'Rosa Seller' },
      { id: buyer2, phoneE164: null, displayName: 'Beto' },
      { id: ids.buyer, phoneE164: null, displayName: 'Ana Maria' },
    ]);
    await db
      .insert(vendorUser)
      .values({ id: randomUUID(), vendorId: ids.free, userId: ids.seller, role: 'owner' });
    users.set('t-seller', ids.seller);
    users.set('t-buyer', ids.buyer);
    users.set('t-buyer2', buyer2);
    for (const [pid, vid] of [
      [ids.p1, ids.free],
      [ids.p2, ids.pro],
      [ids.p3, ids.free],
    ] as const) {
      await db.insert(product).values({
        id: pid,
        vendorId: vid,
        categoryId: catId,
        slug: `dl-item-${pid.slice(0, 8)}`,
        titlePt: 'Casa no Bilene',
        status: 'active',
        publishedAt: new Date(),
      });
      await db.insert(productVariant).values({
        id: randomUUID(),
        productId: pid,
        sku: `DL-${pid.slice(0, 8)}`,
        priceCents: 300_000,
        stockQuantity: 1,
      });
    }
    ranked = [
      { id: ids.p1, vendor: { id: ids.free } },
      { id: ids.p2, vendor: { id: ids.pro } },
      { id: ids.p3, vendor: { id: ids.free } },
    ];
    const auth = {
      me: async (t: string) => {
        const id = users.get(t);
        if (!id) throw new Error('no session');
        return { id };
      },
    };
    const assistant = {
      searchQuery: async () => {
        if (aiFails) throw aiFails;
        return ai();
      },
    };
    const ai = () => ({
      query: 'casa alugar',
      category: 'imoveis',
      province: 'GAZ',
      place: 'Bilene',
      maxPriceCents: 300_000,
      configured: true,
    });
    const catalog = {
      districts: async () => [{ id: randomUUID(), name: 'Bilene', province: 'GAZ' }],
      listProductsCached: async () => ({ total: ranked.length, items: ranked, page: {} }),
    };
    const notifications = {
      notifyVendorOwners: async (to: string, n: { title: string }) =>
        void notes.push({ to, title: n.title }),
      notifyUser: async (to: string, n: { title: string }) =>
        void notes.push({ to, title: n.title }),
    };
    deals = new DealsService(
      db,
      auth as never,
      assistant as never,
      catalog as never,
      notifications as never,
      {
        sendSms: async (to: string, text: string) => {
          smsSent.push({ to, text });
          return { sent: true, channel: 'mock' };
        },
      } as never,
    );
  });
  afterAll(async () => {
    await db.delete(aiAppearance).where(eq(aiAppearance.vendorId, ids.free));
    await close();
  });

  const top = (ip: string, token: string | null = null) =>
    deals.aiTop('quero alugar uma casa em bilene até 3000 por dia', { token, ip }, 'pt');

  it('reads the place as a district and returns the top', async () => {
    const r = await top('10.0.0.1');
    expect(r.understood.district?.name).toBe('Bilene');
    expect(r.understood.maxPriceCents).toBe(300_000);
    expect(r.items.map((i) => i.id)).toEqual([ids.p1, ids.p2, ids.p3]);
  });

  it('too many requests is a 429, and with the AI away the plain search answers (SEC-22)', async () => {
    try {
      aiFails = new AssistantError('Demasiados pedidos.', 'rate_limited');
      await expect(top('10.9.9.1')).rejects.toMatchObject({ status: 429 });
      aiFails = new AssistantError('fora de serviço', 'upstream');
      const out = await top('10.9.9.1');
      expect(out.configured).toBe(false);
      expect(out.items.length).toBeGreaterThan(0);
    } finally {
      aiFails = null;
    }
  });

  it('counts a viewer once a month and tells the free seller what is left', async () => {
    await top('10.0.0.1');
    const forFree = () => notes.filter((n) => n.to === ids.free).map((n) => n.title);
    expect(forFree()).toEqual(['A sua loja apareceu no Modo IA (1 de 30 este mês)']);
    expect(notes.some((n) => n.to === ids.pro)).toBe(false);
    for (let i = 2; i <= 30; i++) await top(`10.0.1.${i}`);
    expect(forFree()).toEqual([
      'A sua loja apareceu no Modo IA (1 de 30 este mês)',
      'A sua loja apareceu no Modo IA (10 de 30 este mês)',
      'A sua loja apareceu no Modo IA (20 de 30 este mês)',
      'A sua loja apareceu no Modo IA (25 de 30 este mês)',
      'Usou as aparições grátis no Modo IA deste mês',
    ]);
  });

  it('leaves a free seller out after 30, but not for a viewer already counted', async () => {
    const fresh = await top('10.0.0.4');
    expect(fresh.items.map((i) => i.id)).toEqual([ids.p2]);
    const again = await top('10.0.1.2');
    expect(again.items.map((i) => i.id)).toEqual([ids.p1, ids.p2, ids.p3]);
    const rows = await db.select().from(aiAppearance).where(eq(aiAppearance.vendorId, ids.free));
    expect(rows.length).toBe(30);
    expect(rows.every((r) => r.month === monthKey())).toBe(true);
  });

  it('shows the seller the count and lifts the limit with Visibilidade IA', async () => {
    const s = await deals.aiStatus('t-seller');
    expect(s).toMatchObject({ used: 30, limit: 30, unlimited: false, priceCents: 20_000 });
    await db
      .update(vendor)
      .set({ aiUnlimitedUntil: new Date(Date.now() + 86_400_000) })
      .where(eq(vendor.id, ids.free));
    expect((await top('10.0.0.5')).items.map((i) => i.id)).toEqual([ids.p1, ids.p2, ids.p3]);
    expect((await deals.aiStatus('t-seller')).via).toBe('ai');
  });

  it('runs an offer, a counter-offer and a private price for that buyer only', async () => {
    await expect(
      deals.createOffers(null, [{ productId: ids.p1, offerCents: 250_000 }]),
    ).rejects.toMatchObject({ status: 401 });
    const sent = await deals.createOffers('t-buyer', [
      { productId: ids.p1, offerCents: 250_000, note: 'Para 3 noites' },
      { productId: ids.p2, offerCents: 300_000 },
    ]);
    expect(sent.map((s) => s.ok)).toEqual([true, false]);
    // The shop is told by SMS, once: a second proposal soon after sends no other.
    await deals.lastOfferSms;
    expect(smsSent).toEqual([
      { to: sellerPhone, text: expect.stringMatching(/^Nhonga: proposta de 2 500 MT por "/) },
    ]);
    const other = await deals.createOffers('t-buyer2', [
      { productId: ids.p1, offerCents: 260_000 },
    ]);
    expect(other[0]!.ok).toBe(true);
    await deals.lastOfferSms;
    expect(smsSent).toHaveLength(1);
    await db.delete(priceOffer).where(eq(priceOffer.buyerUserId, buyer2));
    expect(sent[1]!.message).toMatch(/mais baixa/);
    const twice = await deals.createOffers('t-buyer', [{ productId: ids.p1, offerCents: 240_000 }]);
    expect(twice[0]).toMatchObject({ ok: false, message: expect.stringMatching(/à espera/) });
    const own = await deals.createOffers('t-seller', [{ productId: ids.p1, offerCents: 200_000 }]);
    expect(own[0]!.message).toMatch(/anúncio seu/);

    const incoming = await deals.incoming('t-seller');
    expect(incoming).toHaveLength(1);
    expect(incoming[0]).toMatchObject({
      buyerName: 'Ana',
      offerCents: 250_000,
      note: 'Para 3 noites',
      status: 'pending',
    });

    await expect(deals.respond('t-buyer', incoming[0]!.id, 'accept')).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      deals.respond('t-seller', incoming[0]!.id, 'counter', 240_000),
    ).rejects.toMatchObject({ status: 400 });
    const answered = await deals.respond('t-seller', incoming[0]!.id, 'counter', 280_000);
    expect(answered).toMatchObject({ status: 'countered', privatePriceCents: 280_000 });
    await expect(deals.respond('t-seller', incoming[0]!.id, 'accept')).rejects.toMatchObject({
      status: 409,
    });

    const mine = await deals.myOffer('t-buyer', `dl-item-${ids.p1.slice(0, 8)}`);
    expect(mine).toMatchObject({ status: 'countered', privatePriceCents: 280_000 });
    expect(await deals.myOffer('t-seller', ids.p1)).toBeNull();
    expect(await deals.myOffer(null, ids.p1)).toBeNull();
    expect(notes.at(-1)).toMatchObject({ to: ids.buyer, title: 'Novo preço para si: 2 800 MT' });
  });
});
