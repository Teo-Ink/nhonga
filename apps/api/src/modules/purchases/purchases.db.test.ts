import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { PurchaseDispute } from '@nhonga/shared';
import { category, product, productVariant } from '../../db/schema/catalog.js';
import { district } from '../../db/schema/identity.js';
import { protectedPurchase, purchaseLedger } from '../../db/schema/purchases.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { signIn } from '../../test/session.js';
import { AccountService } from '../auth/account.service.js';
import { AuthService } from '../auth/auth.service.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import { DISPUTE_REASONS } from './purchase-rules.js';
import { PurchasesService, type PurchaseView } from './purchases.service.js';

// BUY-01 against Postgres: the seller is paid only after the buyer has the
// product, and nobody but Nhonga's team decides a dispute.
describe.skipIf(!hasTestDb)('Compra Protegida (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let auth: AuthService;
  let shop: PurchasesService;
  let buyer: string;
  let seller: string;
  let stranger: string;
  let vendorId: string;
  let catId: string;
  let slug: string;
  let productId: string;
  let here: string;
  let away: string;
  const told: Array<{ to: string; title: string; body: string }> = [];
  const PRICE = 150_000;
  const FEE = 30_000;
  const later = (ms: number): Date => new Date(Date.now() + ms);
  const DAY = 86_400_000;

  beforeAll(async () => {
    process.env['PROTECTED_PURCHASE'] = 'simulated';
    migrateTestDb();
    ({ db, close } = openTestDb());
    auth = new AuthService(db);
    shop = new PurchasesService(db, auth, {
      notifyUser: (_: string, n: { title: string; body: string }) => {
        told.push({ to: 'buyer', title: n.title, body: n.body });
        return Promise.resolve();
      },
      notifyVendorOwners: (_: string, n: { title: string; body: string }) => {
        told.push({ to: 'seller', title: n.title, body: n.body });
        return Promise.resolve();
      },
    } as unknown as NotificationsService);
    buyer = (await signIn(auth)).sessionToken;
    stranger = (await signIn(auth)).sessionToken;
    const s = await signIn(auth);
    seller = s.sessionToken;
    const codes = ['zz1', 'zz2'];
    for (const c of codes) {
      await db.execute(
        sql`insert into province (code, name) values (${c}, ${`Prov ${c}`}) on conflict do nothing`,
      );
    }
    [here, away] = codes as [string, string];
    const districtId = randomUUID();
    await db.execute(sql`insert into district (id, province_code, name)
      values (${districtId}, ${here}, ${`D ${districtId}`}), (${randomUUID()}, ${away}, ${`E ${districtId}`})`);
    expect((await db.select().from(district).where(eq(district.id, districtId))).length).toBe(1);
    vendorId = randomUUID();
    await db.insert(vendor).values({
      id: vendorId,
      slug: `cp-${vendorId.slice(0, 8)}`,
      legalName: 'Loja',
      displayName: 'Loja Protegida',
      vendorType: 'individual',
      status: 'active',
      districtId,
    });
    await db
      .insert(vendorUser)
      .values({ id: randomUUID(), vendorId, userId: s.user.id, role: 'owner' });
    // The rules name categories by slug; this test's own is allowed for the run.
    const cat = `cp-${vendorId.slice(0, 8)}`;
    process.env['PROTECTED_CATEGORIES'] = cat;
    catId = randomUUID();
    await db.insert(category).values({ id: catId, slug: cat, namePt: 'C', nameEn: 'C', level: 1 });
  });

  afterAll(async () => {
    delete process.env['PROTECTED_PURCHASE'];
    delete process.env['PROTECTED_CATEGORIES'];
    await close();
  });

  beforeEach(async () => {
    told.length = 0;
    productId = randomUUID();
    slug = `cp-item-${productId.slice(0, 8)}`;
    await db.insert(product).values({
      id: productId,
      vendorId,
      categoryId: catId,
      slug,
      titlePt: 'Telemóvel',
      status: 'active',
      publishedAt: new Date(),
    });
    await db.insert(productVariant).values({
      id: randomUUID(),
      productId,
      sku: slug,
      priceCents: PRICE,
      stockQuantity: 1,
    });
    await shop.setEnabled(seller, {
      product: slug,
      enabled: true,
      shipSameCents: 0,
      shipOtherCents: FEE,
    });
  });

  const buy = (token = buyer, province = here): Promise<PurchaseView> =>
    shop.create(token, {
      product: slug,
      province,
      deliverTo: 'Bairro Josina Machel, casa 12',
      totalCents: PRICE + (province === away ? FEE : 0),
    });
  const paid = async (province = here): Promise<PurchaseView> =>
    shop.paySimulated(buyer, (await buy(buyer, province)).id);
  /** The category is read from the listing as it was sold. */
  const soldAs = (id: string, slug: string) =>
    db.execute(
      sql`update protected_purchase set listing = jsonb_set(listing, '{category}', to_jsonb(${slug}::text)) where id = ${id}`,
    );
  const stock = async (): Promise<number> =>
    (await db.select().from(productVariant).where(eq(productVariant.productId, productId)))[0]!
      .stockQuantity;

  it('goes from payment to the seller being paid, less the commission', async () => {
    const p = await paid();
    expect(p).toMatchObject({ status: 'paid', side: 'buyer', totalCents: PRICE });
    expect(p.commissionCents).toBeNull(); // the seller's business, not the buyer's
    expect(await stock()).toBe(0);
    // AUD-81: the whole amount is held, and the ledger alone says so.
    const lines = () =>
      db
        .select({ kind: purchaseLedger.kind, cents: purchaseLedger.amountCents })
        .from(purchaseLedger)
        .where(eq(purchaseLedger.purchaseId, p.id));
    const heldBefore = await shop.heldForVendor(vendorId);
    expect(await lines()).toEqual([{ kind: 'held', cents: PRICE }]);

    const s = await shop.get(seller, p.id);
    expect(s.deliveryCode).toBeNull(); // only the buyer has it
    expect(s.receiverPhone).toMatch(/^\+258/);

    await shop.ship(seller, p.id, { photos: [PHOTO] });
    await expect(shop.deliver(seller, p.id, wrong(p.deliveryCode!))).rejects.toThrow(
      /não está certo/,
    );
    expect((await shop.deliver(seller, p.id, p.deliveryCode!)).status).toBe('delivered');
    expect(await shop.confirm(buyer, p.id)).toMatchObject({ status: 'completed', refundCents: 0 });
    expect(await shop.get(seller, p.id)).toMatchObject({
      payoutCents: 135_000,
      commissionCents: 15_000,
      receiverPhone: null,
    });
    // Paid out: the lines sum to zero and nothing of this sale is held any more.
    expect((await lines()).sort((a, b) => a.kind.localeCompare(b.kind))).toEqual([
      { kind: 'commission', cents: -15_000 },
      { kind: 'held', cents: PRICE },
      { kind: 'payout', cents: -135_000 },
      { kind: 'refund', cents: 0 },
    ]);
    expect(await shop.heldForVendor(vendorId)).toBe(heldBefore - PRICE);
    // The same money cannot leave twice, and the past cannot be rewritten.
    await expect(
      db.insert(purchaseLedger).values({
        purchaseId: p.id,
        vendorId,
        kind: 'payout',
        amountCents: -135_000,
        simulated: true,
      }),
    ).rejects.toThrow();
    await expect(
      db.update(purchaseLedger).set({ amountCents: -1 }).where(eq(purchaseLedger.purchaseId, p.id)),
    ).rejects.toThrow();
    await expect(
      db.delete(purchaseLedger).where(eq(purchaseLedger.purchaseId, p.id)),
    ).rejects.toThrow();
    expect(await lines()).toHaveLength(4);
    expect(told.map((t) => `${t.to}: ${t.title}`)).toEqual([
      'seller: Venda paga: pode enviar',
      'buyer: A sua compra foi enviada',
      'buyer: Está tudo bem com a sua compra?',
      expect.stringMatching(/^seller: Vai receber 1.?350 MT$/),
    ]);
  });

  it('adds the carrier fee between provinces, with no commission on it', async () => {
    const p = await paid(away);
    expect(p).toMatchObject({ shippingCents: FEE, totalCents: PRICE + FEE, otherProvince: true });
    await expect(shop.ship(seller, p.id, { photos: [PHOTO] })).rejects.toThrow(/portador/);
    await shop.ship(seller, p.id, {
      note: 'Sr. João, transportes diários, 84 000 0000',
      photos: [PHOTO],
    });
    await shop.confirm(buyer, p.id);
    expect((await shop.get(seller, p.id)).payoutCents).toBe(135_000 + FEE);
  });

  it('refuses a province the seller does not send to, and a total that changed', async () => {
    await expect(
      shop.create(buyer, { product: slug, province: away, deliverTo: 'Casa 1', totalCents: PRICE }),
    ).rejects.toThrow(/total mudou/);
    await shop.setEnabled(seller, { product: slug, enabled: true, shipSameCents: 0 });
    await expect(buy(buyer, away)).rejects.toThrow(/não envia/);
    await expect(shop.setEnabled(seller, { product: slug, enabled: true })).rejects.toThrow(
      /quanto custa o envio/,
    );
  });

  it('two buyers paying for the last one: one gets it, the other is not charged', async () => {
    const a = await buy(buyer);
    const b = await buy(stranger);
    const r = await Promise.allSettled([
      shop.paySimulated(buyer, a.id),
      shop.paySimulated(stranger, b.id),
    ]);
    expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rows = await db
      .select({ s: protectedPurchase.status })
      .from(protectedPurchase)
      .where(eq(protectedPurchase.productId, productId));
    expect(rows.map((x) => x.s).sort()).toEqual(['awaiting_payment', 'paid']);
  });

  it('a double tap on confirm pays once', async () => {
    const p = await paid();
    await shop.ship(seller, p.id, { photos: [PHOTO] });
    const r = await Promise.allSettled([1, 2, 3].map(() => shop.confirm(buyer, p.id)));
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  });

  it('cancelled before it is sent: all the money back, and the article for sale again', async () => {
    const p = await paid(away);
    expect(await shop.cancel(buyer, p.id)).toMatchObject({
      status: 'refunded',
      refundCents: PRICE + FEE,
    });
    expect(await stock()).toBe(1);
    const q = await paid();
    await shop.ship(seller, q.id, { photos: [PHOTO] });
    await expect(shop.cancel(buyer, q.id)).rejects.toThrow(/mudou de estado/);
  });

  it('the timers: not sent is refunded, silence after delivery pays the seller', async () => {
    const a = await paid();
    await shop.sweep(later(2 * DAY));
    expect((await shop.get(buyer, a.id)).status).toBe('paid');
    await shop.sweep(later(3 * DAY + 1000));
    expect(await shop.get(buyer, a.id)).toMatchObject({ status: 'refunded', refundCents: PRICE });

    const b = await paid();
    await shop.ship(seller, b.id, { photos: [PHOTO] });
    await shop.deliver(seller, b.id, b.deliveryCode!);
    await shop.sweep(later(3 * DAY - 60_000));
    expect((await shop.get(buyer, b.id)).status).toBe('delivered');
    await shop.sweep(later(3 * DAY + 60_000));
    expect((await shop.get(buyer, b.id)).status).toBe('completed');
  });

  it('from another province there are five days to check', async () => {
    const p = await paid(away);
    await shop.ship(seller, p.id, { note: 'Sr. João, 84 000 0000', photos: [PHOTO] });
    await shop.deliver(seller, p.id, p.deliveryCode!);
    await shop.sweep(later(5 * DAY - 60_000));
    expect((await shop.get(buyer, p.id)).status).toBe('delivered');
    await shop.sweep(later(5 * DAY + 60_000));
    expect((await shop.get(buyer, p.id)).status).toBe('completed');
  });

  it('sent and never handed over, or a suspended shop: a person looks, no timer pays', async () => {
    const a = await paid();
    await shop.ship(seller, a.id, { photos: [PHOTO] });
    await shop.sweep(later(15 * DAY));
    expect(await shop.get(buyer, a.id)).toMatchObject({
      status: 'disputed',
      disputeReason: 'team',
    });

    await db
      .update(productVariant)
      .set({ stockQuantity: 1 })
      .where(eq(productVariant.productId, productId));
    const b = await paid();
    await shop.ship(seller, b.id, { photos: [PHOTO] });
    await shop.deliver(seller, b.id, b.deliveryCode!);
    await db.update(vendor).set({ status: 'suspended' }).where(eq(vendor.id, vendorId));
    await shop.sweep(later(4 * DAY));
    await db.update(vendor).set({ status: 'active' }).where(eq(vendor.id, vendorId));
    expect((await shop.get(buyer, b.id)).status).toBe('disputed');
  });

  it('the product goes back first: asked once, the seller confirms, then a person decides', async () => {
    const p = await paid();
    await shop.ship(seller, p.id, { photos: [PHOTO] });
    await expect(shop.requestReturn(p.reference)).rejects.toThrow(/Só se pede uma vez/);
    await shop.dispute(buyer, p.id, {
      reason: 'different',
      text: 'É outro modelo, não o do anúncio.',
      photos: [PHOTO],
    });
    await expect(shop.returned(seller, p.id)).rejects.toThrow(/mudou de estado/);
    await shop.requestReturn(p.reference);
    await expect(shop.requestReturn(p.reference)).rejects.toThrow(/Só se pede uma vez/);
    expect(await shop.get(buyer, p.id)).toMatchObject({
      status: 'disputed',
      returnRequestedAt: expect.any(String),
      returnedAt: null,
    });
    await expect(shop.returned(buyer, p.id)).rejects.toThrow();
    expect(await shop.returned(seller, p.id)).toMatchObject({ returnedAt: expect.any(String) });
    await shop.sweep(later(30 * DAY));
    expect((await shop.get(buyer, p.id)).status).toBe('disputed'); // no timer pays
    await shop.decide(p.reference, { refundCents: PRICE, note: 'Voltou ao vendedor.' }, null);
    expect(await shop.get(buyer, p.id)).toMatchObject({ status: 'refunded', refundCents: PRICE });
  });

  it('a return has a deadline and the buyer proves the sending (AUD-78)', async () => {
    await db.update(productVariant).set({ stockQuantity: 1 });
    const p = await paid();
    await shop.ship(seller, p.id, { photos: [PHOTO] });
    await shop.dispute(buyer, p.id, {
      reason: 'broken',
      text: 'Chegou com o ecrã partido, não liga.',
      photos: [PHOTO],
    });
    await expect(shop.returnSent(buyer, p.id, { photos: [PHOTO] })).rejects.toThrow(
      /mudou de estado/,
    );
    await shop.requestReturn(p.reference);
    const asked = await shop.get(buyer, p.id);
    expect(asked.returnDueAt).toEqual(expect.any(String));
    expect(asked.returnSentAt).toBeNull();
    // Only the buyer sends it, with a photo, and once.
    await expect(shop.returnSent(seller, p.id, { photos: [PHOTO] })).rejects.toThrow();
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const overdue = (): string[] =>
      warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('return_overdue'));
    try {
      // Late to send: the team is told once, and no money moves.
      await shop.sweep(later(8 * DAY));
      await shop.sweep(later(9 * DAY));
      expect(overdue()).toEqual([
        `ALERT payment_review return_overdue ref=${p.reference} step=buyer_did_not_send`,
      ]);
      expect((await shop.get(buyer, p.id)).status).toBe('disputed');

      told.length = 0;
      const sent = await shop.returnSent(buyer, p.id, { note: 'Portador Nagi', photos: [PHOTO] });
      expect(sent).toMatchObject({ returnSentAt: expect.any(String), returnNote: 'Portador Nagi' });
      expect(sent.photos.some((x) => x.step === 'return')).toBe(true);
      expect(JSON.stringify(told)).toContain('A devolução está a caminho');
      await expect(shop.returnSent(buyer, p.id, { photos: [PHOTO] })).rejects.toThrow(
        /Já registou/,
      );
      // The seller now has the same days to confirm.
      await shop.sweep(later(3 * DAY));
      expect(overdue()).toHaveLength(1);
      await shop.sweep(later(8 * DAY));
      expect(overdue()[1]).toContain('step=seller_did_not_confirm');
    } finally {
      warn.mockRestore();
    }
    await shop.returned(seller, p.id);
    await shop.decide(p.reference, { refundCents: PRICE, note: 'Voltou ao vendedor.' }, null);
    expect((await shop.get(buyer, p.id)).status).toBe('refunded');
  });

  it('a size that does not fit goes back, in fashion only, and the buyer pays the carrier', async () => {
    const body = PurchaseDispute.parse({
      reason: 'size',
      text: 'É 38 e eu calço 41, não me serve.',
      photos: [PHOTO],
    });
    const other = await paid();
    await shop.ship(seller, other.id, { photos: [PHOTO] });
    expect((await shop.get(buyer, other.id)).sizeReturn).toBe(false);
    await expect(shop.dispute(buyer, other.id, body)).rejects.toThrow(/roupa e calçado/);

    await db.update(productVariant).set({ stockQuantity: 1 });
    const p = await paid();
    await shop.ship(seller, p.id, { photos: [PHOTO] });
    await soldAs(p.id, 'moda');
    expect((await shop.get(buyer, p.id)).sizeReturn).toBe(true);
    await shop.dispute(buyer, p.id, body);
    told.length = 0;
    await shop.requestReturn(p.reference);
    expect(JSON.stringify(told)).toContain('O portador é por sua conta');
    expect(JSON.stringify(told)).not.toContain('Combine e pague o portador');
    await shop.returned(seller, p.id);
    await shop.decide(p.reference, { refundCents: PRICE, note: 'Tamanho trocado.' }, null);
    expect((await shop.get(buyer, p.id)).status).toBe('refunded');
  });

  it('a dispute is judged on the listing that was sold, not on a later edit (AUD-76)', async () => {
    await db
      .update(product)
      .set({ descriptionPt: 'Novo, na caixa.', attributes: { Estado: 'Novo' } })
      .where(eq(product.id, productId));
    const p = await paid();
    await shop.ship(seller, p.id, { photos: [PHOTO] });
    await db
      .update(product)
      .set({ descriptionPt: 'Usado, com riscos.', attributes: { Estado: 'Usado' } })
      .where(eq(product.id, productId));
    await shop.dispute(buyer, p.id, {
      reason: 'different',
      text: 'Dizia novo e veio usado, com riscos.',
      photos: [PHOTO],
    });
    const d = (await shop.disputes()).find((x) => x.reference === p.reference);
    expect(d?.listing).toMatchObject({
      description: 'Novo, na caixa.',
      attributes: { Estado: 'Novo' },
    });
  });

  it('the form accepts every reason the rules know (AUD-75)', () => {
    expect([...PurchaseDispute.shape.reason.options].sort()).toEqual([...DISPUTE_REASONS].sort());
  });

  it('a dispute stops the clock; the team splits the money, once', async () => {
    const p = await paid(away);
    await shop.ship(seller, p.id, { note: 'Sr. João, 84 000 0000', photos: [PHOTO] });
    await shop.deliver(seller, p.id, p.deliveryCode!);
    await shop.dispute(buyer, p.id, {
      reason: 'broken',
      text: 'O ecrã veio partido.',
      photos: [PHOTO],
    });
    await shop.sweep(later(30 * DAY));
    await expect(shop.confirm(buyer, p.id)).rejects.toThrow(/mudou de estado/);
    await shop.answer(seller, p.id, 'Saiu daqui em bom estado, tenho fotos.');
    const mine = (await shop.disputes()).find((d) => d.reference === p.reference);
    expect(mine).toMatchObject({ deliveredWithCode: true, sellerAnswer: expect.any(String) });

    const over = { refundCents: PRICE + FEE + 1, note: 'mais do que pagou' };
    await expect(shop.decide(p.reference, over, null)).rejects.toThrow(/mais do que/);
    const half = { refundCents: 50_000, note: 'Desconto acordado pelo ecrã.' };
    expect(await shop.decide(p.reference, half, null)).toEqual({
      status: 'completed',
      refundCents: 50_000,
      payoutCents: 90_000 + FEE,
    });
    await expect(shop.decide(p.reference, half, null)).rejects.toThrow(/já foi decidida/);
  });

  it('stops guessing the code after ten tries', async () => {
    const p = await paid();
    await shop.ship(seller, p.id, { photos: [PHOTO] });
    const bad = wrong(p.deliveryCode!);
    await Promise.allSettled(Array.from({ length: 12 }, () => shop.deliver(seller, p.id, bad)));
    await expect(shop.deliver(seller, p.id, p.deliveryCode!)).rejects.toThrow(/Demasiadas/);
  });

  it('is closed to everyone else, and to the wrong side', async () => {
    await expect(buy(seller)).rejects.toThrow(/próprio anúncio/);
    const p = await buy();
    await expect(shop.get(seller, p.id)).rejects.toThrow(/não encontrada/); // not paid yet
    await shop.paySimulated(buyer, p.id);
    await expect(shop.get(stranger, p.id)).rejects.toThrow(/não encontrada/);
    await expect(shop.ship(buyer, p.id, { photos: [PHOTO] })).rejects.toThrow(/não encontrada/);
    await expect(shop.confirm(seller, p.id)).rejects.toThrow(/não encontrada/);
    await expect(new AccountService(db, auth).deleteAccount(buyer)).rejects.toThrow(/em curso/);
  });

  it('a relative in another province receives it with a photo, without an account', async () => {
    const c = await shop.create(buyer, {
      product: slug,
      province: away,
      deliverTo: 'Terminal da Junta, Maputo',
      totalCents: PRICE + FEE,
      receiver: { name: 'Tia Amélia', phone: '84 111 2222' },
    });
    const link = (await shop.paySimulated(buyer, c.id)).receiveToken!;
    expect(await shop.receiving(link)).toMatchObject({
      status: 'waiting',
      receiverName: 'Tia Amélia',
    });
    await expect(shop.receive(link, { name: 'Amélia', photos: [PHOTO] })).rejects.toThrow(/mudou/);

    const sent = await shop.ship(seller, c.id, { note: 'Sr. João, 84 000 0000', photos: [PHOTO] });
    expect(sent).toMatchObject({ receiverPhone: '+258841112222', receiveToken: null });
    const page = await shop.receiving(link);
    expect(page.status).toBe('ready');
    expect(JSON.stringify(page)).not.toContain(String(PRICE)); // it may be a present
    expect((await shop.photoForReceiver(link, page.photos[0]!.id)).contentType).toBe('image/webp');

    expect((await shop.receive(link, { name: 'Amélia', photos: [PHOTO] })).status).toBe('received');
    const mine = await shop.get(buyer, c.id);
    expect(mine).toMatchObject({ status: 'delivered', receivedBy: 'Amélia' });
    expect(mine.photos.map((p) => p.step)).toEqual(['sent', 'received']);
    expect(told.at(-2)?.title).toBe('Amélia recebeu a sua compra');

    // The relative cannot release the money, and the link ends with the purchase.
    await shop.confirm(buyer, c.id);
    await expect(shop.receiving(link)).rejects.toThrow(/já não está activo/);
  });

  it('proof photos: needed for a dispute, private, and deleted long after the end', async () => {
    const p = await paid();
    await shop.ship(seller, p.id, { photos: [PHOTO] });
    const why = { reason: 'fake' as const, text: 'Não é o modelo original.' };
    await expect(shop.dispute(buyer, p.id, why)).rejects.toThrow(/fotografia/);
    const bad = { ...why, photos: ['data:image/png;base64,bm90IGFuIGltYWdl'] };
    await expect(shop.dispute(buyer, p.id, bad)).rejects.toThrow(/imagem/);
    expect((await shop.get(buyer, p.id)).status).toBe('shipped'); // nothing half done
    const d = await shop.dispute(buyer, p.id, { ...why, photos: [PHOTO, PHOTO] });
    expect(d.photos).toHaveLength(3);
    const one = d.photos[0]!.id;
    await expect(shop.photoForSide(stranger, p.id, one)).rejects.toThrow(/não encontrada/);
    expect((await shop.photoForSide(seller, p.id, one)).bytes.length).toBeGreaterThan(10);
    await shop.decide(p.reference, { refundCents: PRICE, note: 'Artigo falso, confirmado.' }, null);
    await shop.sweep(later(179 * DAY));
    expect((await shop.get(buyer, p.id)).photos).toHaveLength(3);
    await shop.sweep(later(181 * DAY));
    expect((await shop.get(buyer, p.id)).photos).toHaveLength(0);
  });

  it('says which terms are in force', () => {
    expect(shop.info()).toMatchObject({
      maxPriceCents: 1_500_000,
      checkDays: 3,
      checkDaysOther: 5,
      simulated: true,
    });
  });

  it('a shop turns it on for all its listings at once, and hears why some cannot (BUY-05)', async () => {
    await shop.setEnabled(seller, { product: slug, enabled: false });
    const noPrice = randomUUID();
    await db.insert(product).values({
      id: noPrice,
      vendorId,
      categoryId: catId,
      slug: `cp-free-${noPrice.slice(0, 8)}`,
      titlePt: 'Sem preço',
      status: 'active',
      publishedAt: new Date(),
    });
    await expect(shop.setEnabledAll(stranger, { shipSameCents: 5_000 })).rejects.toThrow(/loja/);
    const r = await shop.setEnabledAll(seller, { shipSameCents: 5_000 });
    expect(r.enabled).toBe(1);
    expect(r.skipped).toContainEqual({
      title: 'Sem preço',
      why: expect.stringMatching(/preço|esgotado/),
    });
    expect(await shop.offer(buyer, slug)).toMatchObject({
      available: true,
      shipSameCents: 5_000,
      shipOtherCents: null,
    });
    // Again: nothing new to turn on, and the fees already set are kept.
    expect((await shop.setEnabledAll(seller, { shipSameCents: 9_000 })).enabled).toBe(0);
    expect((await shop.offer(buyer, slug))?.shipSameCents).toBe(5_000);
    await db.delete(product).where(eq(product.id, noPrice));
  });

  it('after every case above, each purchase and its ledger agree (AUD-81)', async () => {
    expect(await shop.ledgerProblems()).toEqual([]);
    // And a purchase whose money was never written down is found.
    const p = await paid();
    await db.execute(sql`alter table purchase_ledger disable trigger purchase_ledger_no_change`);
    await db.delete(purchaseLedger).where(eq(purchaseLedger.purchaseId, p.id));
    await db.execute(sql`alter table purchase_ledger enable trigger purchase_ledger_no_change`);
    expect(await shop.ledgerProblems()).toEqual([
      { reference: p.reference, expected: PRICE, ledger: 0 },
    ]);
    await db.delete(protectedPurchase).where(eq(protectedPurchase.id, p.id));
  });

  it('switched off with a purchase under way: that purchase is finished as agreed (AUD-80)', async () => {
    const p = await paid();
    process.env['PROTECTED_PURCHASE'] = '';
    try {
      const mine = await shop.list(buyer);
      expect(mine.enabled).toBe(true);
      expect(mine.items.map((i) => i.id)).toContain(p.id);
      await shop.ship(seller, p.id, { photos: [PHOTO] });
      expect((await shop.deliver(seller, p.id, p.deliveryCode!)).status).toBe('delivered');
      // The timer still pays the seller when the buyer says nothing.
      await db
        .update(protectedPurchase)
        .set({ releaseAt: later(-1000) })
        .where(eq(protectedPurchase.id, p.id));
      expect(await shop.sweep()).toBeGreaterThanOrEqual(1);
      expect((await shop.get(buyer, p.id)).status).toBe('completed');
      // And nothing new can be paid for while it is off.
      await expect(shop.paySimulated(buyer, p.id)).rejects.toThrow(/Não encontrado/);
    } finally {
      process.env['PROTECTED_PURCHASE'] = 'simulated';
    }
  });

  it('does not exist while it is off', async () => {
    process.env['PROTECTED_PURCHASE'] = '';
    try {
      expect(shop.info()).toBeNull();
      expect(await shop.offer(buyer, slug)).toBeNull();
      await expect(buy()).rejects.toThrow(/Não encontrado/);
      const nobody = (await signIn(auth)).sessionToken;
      expect(await shop.list(nobody)).toEqual({ enabled: false, items: [] });
    } finally {
      process.env['PROTECTED_PURCHASE'] = 'simulated';
    }
  });
});

const PHOTO =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const wrong = (code: string): string => (code === '000000' ? '111111' : '000000');
