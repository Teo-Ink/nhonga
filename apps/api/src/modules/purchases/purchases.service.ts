import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db, Tx } from '../../db/types.js';
import { category, product, productImage } from '../../db/schema/catalog.js';
import { priceOffer } from '../../db/schema/deals.js';
import { appUser, district } from '../../db/schema/identity.js';
import {
  type PhotoStep,
  type LedgerKind,
  protectedPurchase,
  purchaseLedger,
  purchasePhoto,
  type PurchaseStatus,
  type SoldListing,
} from '../../db/schema/purchases.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import { normaliseMzMsisdn } from '@nhonga/shared';
import { MediaError, sanitiseImage } from '../media/media.service.js';
import { AuthService } from '../auth/auth.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  checkDaysFor,
  commissionOf,
  type DisputeReason,
  MAX_CODE_ATTEMPTS,
  purchaseRules,
  type PurchaseRules,
  shippingFor,
  split,
  whyNot,
} from './purchase-rules.js';

type Row = typeof protectedPurchase.$inferSelect;
export type Side = 'buyer' | 'seller';

export interface ListingOffer {
  /** The buyer may use it on this listing now. */
  readonly available: boolean;
  /** The caller owns the listing: what the switch shows. */
  readonly owner: { readonly enabled: boolean; readonly blocked: string | null } | null;
  readonly priceCents: number;
  /** Where the article is, and what the carrier costs: null = not sent there. */
  readonly province: string | null;
  readonly shipSameCents: number | null;
  readonly shipOtherCents: number | null;
  readonly commissionPercent: number;
  /** For the app versions from before 28 Dec 2026, which count in hours. */
  readonly checkHours: number;
  readonly checkDays: number;
  readonly checkDaysOther: number;
  readonly shipDays: number;
  readonly simulated: boolean;
}

/** The terms in force, for the pages that explain them. */
export interface ProtectionInfo {
  readonly maxPriceCents: number;
  readonly categories: readonly string[];
  readonly checkDays: number;
  readonly checkDaysOther: number;
  readonly shipDays: number;
  readonly simulated: boolean;
}

export interface PurchaseView {
  readonly id: string;
  readonly reference: string;
  readonly side: Side;
  readonly status: PurchaseStatus;
  readonly product: { readonly title: string; readonly slug: string };
  readonly otherName: string;
  /** Whom to hand it to: the buyer or whoever they named. For the seller, until it ends. */
  readonly receiverName: string | null;
  readonly receiverPhone: string | null;
  /** Who said they have it, on the receiver's page. */
  readonly receivedBy: string | null;
  readonly photos: readonly PhotoRef[];
  readonly deliverTo: string;
  readonly priceCents: number;
  /** Carrier fee, on top of the price. */
  readonly shippingCents: number;
  readonly totalCents: number;
  readonly deliverProvince: string;
  readonly otherProvince: boolean;
  /** Clothes and shoes may go back when the size does not fit (BUY-04). */
  readonly sizeReturn: boolean;
  /** Only the seller sees the commission. */
  readonly commissionCents: number | null;
  readonly refundCents: number | null;
  readonly payoutCents: number | null;
  /** Only the buyer sees these two, to give to whoever receives it. */
  readonly deliveryCode: string | null;
  readonly receiveToken: string | null;
  readonly shipNote: string | null;
  readonly shipBy: string | null;
  readonly releaseAt: string | null;
  readonly disputeReason: string | null;
  readonly disputeText: string | null;
  readonly sellerAnswer: string | null;
  /** The team asked for the product back, and the seller has it again. */
  readonly returnRequestedAt: string | null;
  readonly returnedAt: string | null;
  /** AUD-78: the deadline of the step in course, and the buyer's proof of sending. */
  readonly returnDueAt: string | null;
  readonly returnSentAt: string | null;
  readonly returnNote: string | null;
  readonly decisionNote: string | null;
  readonly simulated: boolean;
  readonly createdAt: string;
  readonly closedAt: string | null;
}

export interface PhotoRef {
  readonly id: string;
  readonly step: PhotoStep;
  readonly at: string;
}

/** What the receiver sees: nothing about the price, it may be a present. */
export interface ReceiveView {
  readonly status: 'waiting' | 'ready' | 'received';
  readonly title: string;
  readonly shopName: string;
  readonly receiverName: string | null;
  readonly shipNote: string | null;
  readonly photos: readonly PhotoRef[];
}

export interface DisputeView extends Omit<
  PurchaseView,
  'side' | 'deliveryCode' | 'receiveToken' | 'otherName' | 'sizeReturn'
> {
  readonly buyerPhone: string | null;
  readonly buyerName: string;
  readonly shopName: string;
  readonly shopSlug: string;
  /** The phone's IMEI, to compare with the one in the buyer's hands (TRUST-01). */
  readonly imei: string | null;
  /** The listing as it was when bought, not as it is now (AUD-76). */
  readonly listing: SoldListing | null;
  readonly deliveredWithCode: boolean;
  readonly shippedAt: string | null;
  readonly deliveredAt: string | null;
  readonly disputedAt: string | null;
}

const PHOTO_DAYS = 180;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const mt = (cents: number): string => `${Math.round(cents / 100).toLocaleString('pt-PT')} MT`;

/**
 * BUY-01: Compra Protegida. Using it is a choice: a buyer and a seller can
 * always deal directly, as before. When they use it, the seller is paid only
 * after the buyer has the product.
 *
 * Every step is one conditional UPDATE on the current status, so two taps, or
 * a tap and the timer, can never both move the same purchase.
 */
@Injectable()
export class PurchasesService {
  private readonly log = new Logger('Purchases');

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly auth: AuthService,
    private readonly notifications: NotificationsService,
  ) {}

  private get rules(): PurchaseRules {
    return purchaseRules();
  }

  private requireOn(): PurchaseRules {
    const rules = this.rules;
    if (rules.mode === 'off') throw new NotFoundException('Não encontrado.');
    return rules;
  }

  private async listing(ref: string) {
    const row = (
      await this.db
        .select({
          id: product.id,
          slug: product.slug,
          title: product.titlePt,
          description: product.descriptionPt,
          attributes: product.attributes,
          enabled: product.protectedPurchase,
          priceCents: product.displayPriceCents,
          inStock: product.inStock,
          category: category.slug,
          vendorId: vendor.id,
          vendorStatus: vendor.status,
          province: district.provinceCode,
          shipSameCents: product.shipSameCents,
          shipOtherCents: product.shipOtherCents,
        })
        .from(product)
        .innerJoin(category, eq(category.id, product.categoryId))
        .innerJoin(vendor, eq(vendor.id, product.vendorId))
        .leftJoin(
          district,
          eq(district.id, sql`coalesce(${product.districtId}, ${vendor.districtId})`),
        )
        .where(
          and(
            UUID.test(ref) ? eq(product.id, ref) : eq(product.slug, ref),
            eq(product.status, 'active'),
          ),
        )
    )[0];
    if (!row) throw new NotFoundException('Anúncio não encontrado.');
    return row;
  }

  private async isMember(vendorId: string, userId: string): Promise<boolean> {
    const row = await this.db
      .select({ id: vendorUser.id })
      .from(vendorUser)
      .where(and(eq(vendorUser.vendorId, vendorId), eq(vendorUser.userId, userId)))
      .limit(1);
    return row.length > 0;
  }

  /** The price agreed with this buyer (AI-08) while it lasts, or the listing's. */
  private async priceFor(productId: string, listCents: number, userId: string): Promise<number> {
    const o = (
      await this.db
        .select()
        .from(priceOffer)
        .where(and(eq(priceOffer.productId, productId), eq(priceOffer.buyerUserId, userId)))
        .orderBy(desc(priceOffer.createdAt))
        .limit(1)
    )[0];
    if (!o?.privateUntil || o.privateUntil.getTime() < Date.now()) return listCents;
    if (o.status === 'accepted') return o.offerCents;
    return o.status === 'countered' && o.counterCents ? o.counterCents : listCents;
  }

  // ── On the listing ──────────────────────────────────────────────

  info(): ProtectionInfo | null {
    const r = this.rules;
    if (r.mode === 'off') return null;
    return {
      maxPriceCents: r.maxPriceCents,
      categories: r.categories,
      checkDays: r.checkDays,
      checkDaysOther: r.checkDaysOther,
      shipDays: r.shipDays,
      simulated: true,
    };
  }

  async offer(token: string | null, ref: string): Promise<ListingOffer | null> {
    const rules = this.rules;
    if (rules.mode === 'off') return null;
    const l = await this.listing(ref);
    const userId = token ? await this.auth.requireUserId(token).catch(() => null) : null;
    const mine = userId ? await this.isMember(l.vendorId, userId) : false;
    const blocked = whyNot(l, rules);
    return {
      available: l.enabled && !mine && blocked === null,
      owner: mine ? { enabled: l.enabled, blocked } : null,
      priceCents: userId ? await this.priceFor(l.id, l.priceCents, userId) : l.priceCents,
      province: l.province,
      shipSameCents: l.shipSameCents,
      shipOtherCents: l.shipOtherCents,
      commissionPercent: rules.commissionBps / 100,
      checkHours: rules.checkDays * 24,
      checkDays: rules.checkDays,
      checkDaysOther: rules.checkDaysOther,
      shipDays: rules.shipDays,
      simulated: true,
    };
  }

  /** The seller turns it on or off for one listing. */
  async setEnabled(
    token: string | null,
    input: {
      product: string;
      enabled: boolean;
      shipSameCents?: number | null;
      shipOtherCents?: number | null;
    },
  ): Promise<{ enabled: boolean }> {
    const rules = this.requireOn();
    const userId = await this.auth.requireUserId(token);
    const l = await this.listing(input.product);
    if (!(await this.isMember(l.vendorId, userId))) {
      throw new ForbiddenException('Este anúncio não é da sua loja.');
    }
    if (!input.enabled) {
      await this.db.update(product).set({ protectedPurchase: false }).where(eq(product.id, l.id));
      return { enabled: false };
    }
    const blocked = whyNot(l, rules);
    if (blocked) throw new BadRequestException(blocked);
    const same = input.shipSameCents ?? null;
    const other = input.shipOtherCents ?? null;
    if (same === null && other === null) {
      throw new BadRequestException('Indique quanto custa o envio, pelo menos na sua província.');
    }
    await this.db
      .update(product)
      .set({ protectedPurchase: true, shipSameCents: same, shipOtherCents: other })
      .where(eq(product.id, l.id));
    return { enabled: true };
  }

  /**
   * BUY-05: a shop with many listings turns it on once. Every active listing of
   * the shop that can have it gets it, with the same carrier fees; the others
   * come back with the reason, in the seller's words. Listings that already
   * have it keep their own fees.
   */
  async setEnabledAll(
    token: string | null,
    input: { shipSameCents: number; shipOtherCents?: number | null },
  ): Promise<{ enabled: number; already: number; skipped: Array<{ title: string; why: string }> }> {
    const rules = this.requireOn();
    const userId = await this.auth.requireUserId(token);
    const shops = await this.db
      .select({ id: vendorUser.vendorId })
      .from(vendorUser)
      .where(eq(vendorUser.userId, userId));
    if (shops.length === 0) throw new ForbiddenException('Ainda não tem uma loja.');
    const rows = await this.db
      .select({
        id: product.id,
        title: product.titlePt,
        enabled: product.protectedPurchase,
        priceCents: product.displayPriceCents,
        inStock: product.inStock,
        category: category.slug,
        vendorStatus: vendor.status,
        province: district.provinceCode,
      })
      .from(product)
      .innerJoin(category, eq(category.id, product.categoryId))
      .innerJoin(vendor, eq(vendor.id, product.vendorId))
      .leftJoin(
        district,
        eq(district.id, sql`coalesce(${product.districtId}, ${vendor.districtId})`),
      )
      .where(
        and(
          inArray(
            product.vendorId,
            shops.map((s) => s.id),
          ),
          eq(product.status, 'active'),
        ),
      )
      .limit(500);
    const skipped: Array<{ title: string; why: string }> = [];
    const turnOn: string[] = [];
    let already = 0;
    for (const l of rows) {
      if (l.enabled) {
        already += 1;
        continue;
      }
      const why = whyNot(l, rules);
      if (why) skipped.push({ title: l.title, why });
      else turnOn.push(l.id);
    }
    if (turnOn.length > 0) {
      await this.db
        .update(product)
        .set({
          protectedPurchase: true,
          shipSameCents: input.shipSameCents,
          shipOtherCents: input.shipOtherCents ?? null,
        })
        .where(inArray(product.id, turnOn));
    }
    return { enabled: turnOn.length, already, skipped };
  }

  // ── Buying ──────────────────────────────────────────────────────

  async create(
    token: string | null,
    input: {
      product: string;
      province: string;
      deliverTo: string;
      totalCents: number;
      receiver?: { name: string; phone: string };
    },
  ): Promise<PurchaseView> {
    const rules = this.requireOn();
    const userId = await this.auth.requireUserId(token);
    const l = await this.listing(input.product);
    const blocked = whyNot(l, rules);
    if (blocked) throw new BadRequestException(blocked);
    if (!l.enabled) throw new BadRequestException('Este vendedor não usa a Compra Protegida.');
    if (await this.isMember(l.vendorId, userId)) {
      throw new BadRequestException('Não pode comprar o seu próprio anúncio.');
    }
    const priceCents = await this.priceFor(l.id, l.priceCents, userId);
    const receiverPhone = input.receiver ? normaliseMzMsisdn(input.receiver.phone) : null;
    if (input.receiver && !receiverPhone) {
      throw new BadRequestException('O número de quem vai receber não está certo.');
    }
    const known = await this.db
      .select({ id: district.id })
      .from(district)
      .where(eq(district.provinceCode, input.province))
      .limit(1);
    if (known.length === 0) throw new BadRequestException('Escolha a província.');
    const shipping = shippingFor(l, input.province);
    if (!shipping) throw new BadRequestException('Este vendedor não envia para essa província.');
    // The total on the buyer's screen is what they agree to pay.
    const total = priceCents + shipping.cents;
    if (total !== input.totalCents) {
      throw new ConflictException(`O total mudou para ${mt(total)}. Confirme antes de pagar.`);
    }
    const photos = await this.db
      .select({ url: productImage.s3Key })
      .from(productImage)
      .where(eq(productImage.productId, l.id))
      .orderBy(productImage.sortOrder);
    const row = await this.db.transaction(async (tx) => {
      // Two taps on "buy": the same unpaid purchase, not two.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`buy:${userId}:${l.id}`}))`);
      await tx
        .update(protectedPurchase)
        .set({ status: 'cancelled', closedAt: new Date() })
        .where(
          and(
            eq(protectedPurchase.buyerUserId, userId),
            eq(protectedPurchase.productId, l.id),
            eq(protectedPurchase.status, 'awaiting_payment'),
          ),
        );
      const id = randomUUID();
      const tail = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
      return (
        await tx
          .insert(protectedPurchase)
          .values({
            id,
            reference: `C-${new Date().getUTCFullYear()}-${tail}`,
            productId: l.id,
            productTitle: l.title,
            productSlug: l.slug,
            listing: {
              category: l.category,
              description: l.description ?? '',
              attributes: l.attributes,
              photos: photos.map((p) => p.url),
            },
            vendorId: l.vendorId,
            buyerUserId: userId,
            priceCents,
            shippingCents: shipping.cents,
            deliverProvince: input.province,
            otherProvince: shipping.other,
            commissionCents: commissionOf(priceCents, rules.commissionBps),
            simulated: true,
            status: 'awaiting_payment',
            deliverTo: input.deliverTo.trim(),
            receiverName: input.receiver?.name.trim() ?? null,
            receiverPhone,
            receiveToken: randomBytes(18).toString('base64url'),
            deliveryCode: String(randomInt(0, 1_000_000)).padStart(6, '0'),
          })
          .returning()
      )[0]!;
    });
    return this.view(row, 'buyer');
  }

  /** Pretend payment. The real one will come from the gateway's own notice. */
  async paySimulated(token: string | null, id: string): Promise<PurchaseView> {
    const rules = this.requireOn();
    const { row } = await this.mine(token, id, 'buyer');
    const now = new Date();
    const paid = await this.db.transaction(async (tx) => {
      const r = await this.move(tx, row.id, ['awaiting_payment'], {
        status: 'paid',
        paidAt: now,
        shipBy: new Date(now.getTime() + rules.shipDays * DAY),
      });
      if (r?.productId) await this.takeStock(tx, r.productId);
      if (r) await this.book(tx, r, [['held', totalOf(r)]]);
      return r;
    });
    if (!paid) throw stale();
    await this.tellSeller(
      paid,
      'Venda paga: pode enviar',
      `«${paid.productTitle}» está pago. Envie em ${rules.shipDays} dias e peça o código de 6 dígitos na entrega.`,
    );
    return this.view(paid, 'buyer');
  }

  private async takeStock(tx: Tx, productId: string): Promise<void> {
    const taken = await tx.execute(sql`
      update product_variant set stock_quantity = stock_quantity - 1
      where id = (
        select id from product_variant
        where product_id = ${productId} and is_active and stock_quantity > 0
        order by price_cents limit 1 for update
      ) returning id`);
    if ((taken as unknown as unknown[]).length === 0) {
      throw new ConflictException(
        'Outra pessoa acabou de comprar este artigo. Não foi cobrado nada.',
      );
    }
  }

  private async returnStock(tx: Tx, productId: string | null): Promise<void> {
    if (!productId) return;
    await tx.execute(sql`
      update product_variant set stock_quantity = stock_quantity + 1
      where id = (
        select id from product_variant where product_id = ${productId} and is_active
        order by price_cents limit 1
      )`);
  }

  // ── The steps ───────────────────────────────────────────────────

  /** One step, only if the purchase is still in one of these states. */
  private async move(
    db: Db | Tx,
    id: string,
    from: PurchaseStatus[],
    set: Partial<Row>,
  ): Promise<Row | null> {
    const rows = await (db as Db)
      .update(protectedPurchase)
      .set(set)
      .where(and(eq(protectedPurchase.id, id), inArray(protectedPurchase.status, from)))
      .returning();
    return rows[0] ?? null;
  }

  async ship(
    token: string | null,
    id: string,
    input: { note?: string; photos: string[] },
  ): Promise<PurchaseView> {
    const { note } = input;
    const { row } = await this.mine(token, id, 'seller');
    // Between provinces nobody meets: the buyer has to know who is bringing it.
    if (row.otherProvince && (note ?? '').trim().length < 5) {
      throw new BadRequestException('Indique o nome e o contacto do portador.');
    }
    const r = await this.moveWithPhotos(row, ['paid'], 'sent', input.photos, {
      status: 'shipped',
      shippedAt: new Date(),
      shipNote: note?.trim() || null,
    });
    if (!r) throw stale();
    await this.tellBuyer(
      r,
      'A sua compra foi enviada',
      `«${r.productTitle}» vai a caminho. O código ou o link de entrega só se usam com o produto na mão.`,
    );
    return this.view(r, 'seller');
  }

  /** The seller types the code the buyer gave: proof that it was handed over. */
  async deliver(
    token: string | null,
    id: string,
    code: string,
    photos: string[] = [],
  ): Promise<PurchaseView> {
    const rules = this.rules;
    const { row } = await this.mine(token, id, 'seller');
    if (row.status !== 'shipped') throw stale();
    // Counted before it is compared, so guesses sent together all count.
    const tried = await this.db
      .update(protectedPurchase)
      .set({ codeAttempts: sql`${protectedPurchase.codeAttempts} + 1` })
      .where(
        and(
          eq(protectedPurchase.id, row.id),
          eq(protectedPurchase.status, 'shipped'),
          sql`${protectedPurchase.codeAttempts} < ${MAX_CODE_ATTEMPTS}`,
        ),
      )
      .returning({ code: protectedPurchase.deliveryCode });
    if (tried.length === 0) {
      throw new ConflictException(
        'Demasiadas tentativas. Peça ao comprador para confirmar no Nhonga.',
      );
    }
    if (tried[0]!.code !== code.trim()) {
      throw new BadRequestException('O código não está certo. Confirme com o comprador.');
    }
    return this.view(await this.handedOver(row, rules, photos, null), 'seller');
  }

  private async handedOver(
    row: Row,
    rules: PurchaseRules,
    photos: string[],
    receivedBy: string | null,
  ): Promise<Row> {
    const now = new Date();
    const days = checkDaysFor(rules, row.otherProvince);
    const r = await this.moveWithPhotos(row, ['shipped'], 'received', photos, {
      status: 'delivered',
      deliveredAt: now,
      receivedBy,
      releaseAt: new Date(now.getTime() + days * DAY),
    });
    if (!r) throw stale();
    await this.tellBuyer(
      r,
      receivedBy ? `${receivedBy} recebeu a sua compra` : 'Está tudo bem com a sua compra?',
      `Verifique «${r.productTitle}». Se não disser nada em ${days} dias, o vendedor recebe o dinheiro.`,
    );
    return r;
  }

  // ── Whoever receives it (no account) ────────────────────────────

  private async byToken(token: string): Promise<Row> {
    const row = /^[A-Za-z0-9_-]{24}$/.test(token)
      ? (
          await this.db
            .select()
            .from(protectedPurchase)
            .where(eq(protectedPurchase.receiveToken, token))
        )[0]
      : undefined;
    // The link dies with the purchase.
    if (!row || row.paidAt === null || row.closedAt !== null) {
      throw new NotFoundException('Este link já não está activo.');
    }
    return row;
  }

  async receiving(token: string): Promise<ReceiveView> {
    const r = await this.byToken(token);
    const [shop] = await this.db
      .select({ name: vendor.displayName })
      .from(vendor)
      .where(eq(vendor.id, r.vendorId));
    const photos = (await this.photosOf([r.id])).get(r.id) ?? [];
    return {
      status: r.status === 'paid' ? 'waiting' : r.status === 'shipped' ? 'ready' : 'received',
      title: r.productTitle,
      shopName: shop?.name ?? 'Vendedor',
      receiverName: r.receiverName,
      shipNote: r.shipNote,
      photos: photos.filter((p) => p.step === 'sent' || p.step === 'received'),
    };
  }

  /** "Já recebi", with a photo. The buyer still has their hours to check. */
  async receive(token: string, input: { name: string; photos: string[] }): Promise<ReceiveView> {
    const r = await this.byToken(token);
    if (r.status !== 'shipped') throw stale();
    const done = await this.handedOver(r, this.rules, input.photos, input.name.trim());
    await this.tellSeller(
      done,
      `${input.name.trim()} recebeu a encomenda`,
      `«${done.productTitle}» foi entregue. O comprador está a verificar.`,
    );
    return this.receiving(token);
  }

  // ── Proof photos ────────────────────────────────────────────────

  /** A step and its photos together: neither is kept without the other. */
  private async moveWithPhotos(
    row: Row,
    from: PurchaseStatus[],
    step: PhotoStep,
    photos: string[] | undefined,
    set: Partial<Row>,
  ): Promise<Row | null> {
    // Checked before the photos are decoded, which is the expensive part.
    if (!from.includes(row.status)) return null;
    const clean: Array<{ contentType: string; bytes: Buffer }> = [];
    for (const p of photos ?? []) {
      try {
        clean.push(await sanitiseImage(Buffer.from(p.slice(p.indexOf(',') + 1), 'base64')));
      } catch (e) {
        throw new BadRequestException(
          e instanceof MediaError ? e.message : 'Não foi possível ler a imagem.',
        );
      }
    }
    return this.db.transaction(async (tx) => {
      const r = await this.move(tx, row.id, from, set);
      if (r && clean.length > 0) {
        await tx.insert(purchasePhoto).values(
          clean.map((c) => ({
            id: randomUUID(),
            purchaseId: row.id,
            step,
            contentType: c.contentType,
            dataBase64: c.bytes.toString('base64'),
          })),
        );
      }
      return r;
    });
  }

  private async photosOf(ids: string[]): Promise<Map<string, PhotoRef[]>> {
    const out = new Map<string, PhotoRef[]>();
    if (ids.length === 0) return out;
    const rows = await this.db
      .select({
        id: purchasePhoto.id,
        purchaseId: purchasePhoto.purchaseId,
        step: purchasePhoto.step,
        at: purchasePhoto.createdAt,
      })
      .from(purchasePhoto)
      .where(inArray(purchasePhoto.purchaseId, ids))
      .orderBy(purchasePhoto.createdAt);
    for (const { purchaseId, at, ...r } of rows) {
      out.set(purchaseId, [...(out.get(purchaseId) ?? []), { ...r, at: at.toISOString() }]);
    }
    return out;
  }

  private async photo(
    photoId: string,
    allowed: (p: { purchaseId: string; step: PhotoStep }) => boolean,
  ): Promise<{ contentType: string; bytes: Buffer }> {
    const p = UUID.test(photoId)
      ? (await this.db.select().from(purchasePhoto).where(eq(purchasePhoto.id, photoId)))[0]
      : undefined;
    if (!p || !allowed(p)) throw new NotFoundException('Fotografia não encontrada.');
    return { contentType: p.contentType, bytes: Buffer.from(p.dataBase64, 'base64') };
  }

  async photoForSide(token: string | null, id: string, photoId: string) {
    const { row } = await this.mine(token, id);
    return this.photo(photoId, (p) => p.purchaseId === row.id);
  }
  async photoForReceiver(token: string, photoId: string) {
    const row = await this.byToken(token);
    return this.photo(
      photoId,
      (p) => p.purchaseId === row.id && (p.step === 'sent' || p.step === 'received'),
    );
  }
  photoForTeam(photoId: string) {
    return this.photo(photoId, () => true);
  }

  /** "Está tudo bem": the seller is paid. */
  async confirm(token: string | null, id: string): Promise<PurchaseView> {
    const { row } = await this.mine(token, id, 'buyer');
    const r = await this.close(row, ['shipped', 'delivered'], 0, {});
    if (!r) throw stale();
    return this.view(r, 'buyer');
  }

  /** Before it is sent, either side can call it off and the buyer gets it all back. */
  async cancel(token: string | null, id: string): Promise<PurchaseView> {
    const { row, side } = await this.mine(token, id);
    const unpaid = await this.move(this.db, row.id, ['awaiting_payment'], {
      status: 'cancelled',
      closedAt: new Date(),
    });
    if (unpaid) return this.view(unpaid, side);
    const r = await this.close(row, ['paid'], totalOf(row), {
      decisionNote:
        side === 'buyer' ? 'Cancelada pelo comprador antes do envio.' : 'Cancelada pelo vendedor.',
    });
    if (!r) throw stale();
    return this.view(r, side);
  }

  async dispute(
    token: string | null,
    id: string,
    input: { reason: DisputeReason; text: string; photos?: string[] },
  ): Promise<PurchaseView> {
    const { row } = await this.mine(token, id, 'buyer');
    if (input.reason !== 'not_received' && !input.photos?.length) {
      throw new BadRequestException('Junte pelo menos uma fotografia do que recebeu.');
    }
    if (input.reason === 'size' && !(await this.isFashion(row))) {
      throw new BadRequestException('O tamanho só é motivo de devolução em roupa e calçado.');
    }
    const r = await this.moveWithPhotos(row, ['shipped', 'delivered'], 'dispute', input.photos, {
      status: 'disputed',
      disputedAt: new Date(),
      disputeReason: input.reason,
      disputeText: input.text.trim(),
      releaseAt: null,
    });
    if (!r) throw stale();
    this.disputed(r.reference, input.reason);
    await this.tellSeller(
      r,
      'O comprador abriu uma disputa',
      `Sobre «${r.productTitle}». Responda em 48 horas; o dinheiro fica parado até a equipa decidir.`,
    );
    return this.view(r, 'buyer');
  }

  /** BUY-04: clothes and shoes may go back because they do not fit. */
  private async isFashion(row: Row): Promise<boolean> {
    // As it was sold: the seller can move the listing afterwards (AUD-76).
    if (row.listing) return row.listing.category === 'moda';
    if (!row.productId) return false;
    const [p] = await this.db
      .select({ slug: category.slug })
      .from(product)
      .innerJoin(category, eq(category.id, product.categoryId))
      .where(eq(product.id, row.productId));
    return p?.slug === 'moda';
  }

  async answer(
    token: string | null,
    id: string,
    text: string,
    photos: string[] = [],
  ): Promise<PurchaseView> {
    const { row } = await this.mine(token, id, 'seller');
    if (row.sellerAnswer !== null) throw new ConflictException('Já respondeu a esta disputa.');
    const r = await this.moveWithPhotos(row, ['disputed'], 'answer', photos, {
      sellerAnswer: text.trim(),
      sellerAnsweredAt: new Date(),
    });
    if (!r) throw stale();
    return this.view(r, 'seller');
  }

  /**
   * AUD-78: the buyer shows the product left their hands. From here the seller
   * has the same number of days to say it arrived.
   */
  async returnSent(
    token: string | null,
    id: string,
    input: { note?: string | undefined; photos: string[] },
  ): Promise<PurchaseView> {
    const { row } = await this.mine(token, id, 'buyer');
    if (row.returnRequestedAt === null || row.returnedAt !== null) throw stale();
    if (row.returnSentAt !== null) throw new ConflictException('Já registou o envio.');
    const now = new Date();
    const r = await this.moveWithPhotos(row, ['disputed'], 'return', input.photos, {
      returnSentAt: now,
      returnNote: input.note?.trim() || null,
      returnDueAt: new Date(now.getTime() + this.rules.returnDays * DAY),
      returnAlertedAt: null,
    });
    if (!r) throw stale();
    this.log.log(`purchase_return_sent ref=${r.reference}`);
    await this.tellSeller(
      r,
      'A devolução está a caminho',
      `O comprador entregou «${r.productTitle}» ao portador. Confirme quando o tiver de volta.`,
    );
    return this.view(r, 'buyer');
  }

  /** BUY-02: the seller has the product back; the team can now decide. */
  async returned(token: string | null, id: string): Promise<PurchaseView> {
    const { row } = await this.mine(token, id, 'seller');
    const [r] = await this.db
      .update(protectedPurchase)
      .set({ returnedAt: new Date() })
      .where(
        and(
          eq(protectedPurchase.id, row.id),
          eq(protectedPurchase.status, 'disputed'),
          isNotNull(protectedPurchase.returnRequestedAt),
          isNull(protectedPurchase.returnedAt),
        ),
      )
      .returning();
    if (!r) throw stale();
    this.log.log(`purchase_returned ref=${r.reference}`);
    await this.tellBuyer(
      r,
      'O vendedor já tem o produto',
      `«${r.productTitle}» voltou. A nossa equipa vai fechar a disputa.`,
    );
    return this.view(r, 'seller');
  }

  /**
   * Ends a purchase: `refundCents` goes back to the buyer, the rest to the
   * seller less the commission. With real money the partner is told here.
   */
  private async close(
    row: Row,
    from: PurchaseStatus[],
    refundCents: number,
    extra: Partial<Row>,
  ): Promise<Row | null> {
    // The commission agreed when buying, even if the rules changed since.
    const total = totalOf(row);
    const s = split(
      row.priceCents,
      row.shippingCents,
      refundCents,
      (row.commissionCents * 10_000) / row.priceCents,
    );
    const all = s.refundCents === total;
    const r = await this.db.transaction(async (tx) => {
      const moved = await this.move(tx, row.id, from, {
        ...extra,
        ...s,
        status: all ? 'refunded' : 'completed',
        releaseAt: null,
        closedAt: new Date(),
      });
      // Never sent: it can be sold again. Afterwards the seller decides.
      if (moved && all && moved.shippedAt === null) await this.returnStock(tx, moved.productId);
      // In the same step as the state: the money cannot leave twice (AUD-81).
      if (moved) {
        await this.book(tx, moved, [
          ['refund', -s.refundCents],
          ['payout', -s.payoutCents],
          ['commission', -s.keptCents],
        ]);
      }
      return moved;
    });
    if (!r) return null;
    this.log.log(
      `purchase_closed ref=${r.reference} status=${r.status} refund=${s.refundCents} payout=${s.payoutCents} kept=${s.keptCents}`,
    );
    const what = `«${r.productTitle}»`;
    if (s.refundCents > 0) {
      await this.tellBuyer(r, `Devolução: ${mt(s.refundCents)}`, `Compra de ${what} fechada.`);
    }
    if (s.payoutCents > 0) {
      await this.tellSeller(r, `Vai receber ${mt(s.payoutCents)}`, `Venda de ${what} concluída.`);
    } else {
      await this.tellSeller(r, 'Venda anulada', `${what}: o dinheiro foi devolvido ao comprador.`);
    }
    return r;
  }

  // ── The ledger (AUD-81) ───────────────────────────────────────

  /** Lines for one purchase. A second line of a kind is refused by the database. */
  private async book(tx: Tx, r: Row, lines: ReadonlyArray<[LedgerKind, number]>): Promise<void> {
    await tx.insert(purchaseLedger).values(
      lines.map(([kind, amountCents]) => ({
        purchaseId: r.id,
        vendorId: r.vendorId,
        kind,
        // Not -0: the same number whichever way it was reached.
        amountCents: amountCents === 0 ? 0 : amountCents,
        simulated: r.simulated,
      })),
    );
  }

  /** What is held for a shop's open sales, counted from the ledger alone. */
  async heldForVendor(vendorId: string): Promise<number> {
    const [row] = await this.db
      .select({ cents: sql<string>`coalesce(sum(${purchaseLedger.amountCents}), 0)` })
      .from(purchaseLedger)
      .where(eq(purchaseLedger.vendorId, vendorId));
    return Number(row?.cents ?? 0);
  }

  /**
   * Purchases whose lines do not say what their state says: paid and open must
   * sum to the total, ended to zero, never paid to nothing. Each one is logged
   * for the payment-review alarm; none should ever exist.
   */
  async ledgerProblems(
    limit = 50,
  ): Promise<Array<{ reference: string; expected: number; ledger: number }>> {
    const rows = (await this.db.execute(sql`
      select p.reference,
             case when p.paid_at is null or p.status in ('completed', 'refunded') then 0
                  else p.price_cents + p.shipping_cents end as expected,
             coalesce(l.total, 0) as ledger
      from protected_purchase p
      left join (
        select purchase_id, sum(amount_cents) as total from purchase_ledger group by purchase_id
      ) l on l.purchase_id = p.id
      where coalesce(l.total, 0) <>
            case when p.paid_at is null or p.status in ('completed', 'refunded') then 0
                 else p.price_cents + p.shipping_cents end
      limit ${limit}`)) as unknown as Array<{
      reference: string;
      expected: string;
      ledger: string;
    }>;
    const out = rows.map((r) => ({
      reference: r.reference,
      expected: Number(r.expected),
      ledger: Number(r.ledger),
    }));
    for (const p of out) {
      this.log.error(
        `ALERT payment_review ledger_mismatch ref=${p.reference} expected=${p.expected} ledger=${p.ledger}`,
      );
    }
    return out;
  }

  /** The timers: run by the payments job every few minutes. */
  async sweep(now = new Date()): Promise<number> {
    // Runs even when it is off (AUD-80): purchases already made keep their timers.
    let done = 0;
    // The photos are proof for a dispute; long after the end they prove nothing.
    await this.db.execute(sql`
      delete from purchase_photo where purchase_id in (
        select id from protected_purchase
        where closed_at < ${new Date(now.getTime() - PHOTO_DAYS * DAY).toISOString()} limit 200
      )`);
    const due = async (status: PurchaseStatus, when: ReturnType<typeof sql>): Promise<Row[]> =>
      this.db
        .select()
        .from(protectedPurchase)
        .where(and(eq(protectedPurchase.status, status), when))
        .limit(200);

    for (const r of await due(
      'awaiting_payment',
      sql`${protectedPurchase.createdAt} < ${new Date(now.getTime() - DAY).toISOString()}`,
    )) {
      const set = { status: 'cancelled' as const, closedAt: now };
      if (await this.move(this.db, r.id, ['awaiting_payment'], set)) done += 1;
    }
    for (const r of await due('paid', sql`${protectedPurchase.shipBy} < ${now.toISOString()}`)) {
      const note = 'O vendedor não enviou dentro do prazo.';
      if (await this.close(r, ['paid'], totalOf(r), { decisionNote: note })) done += 1;
    }
    for (const r of await due(
      'delivered',
      sql`${protectedPurchase.releaseAt} < ${now.toISOString()}`,
    )) {
      // A shop taken off Nhonga in the meantime is not paid by a timer.
      const [v] = await this.db
        .select({ status: vendor.status })
        .from(vendor)
        .where(eq(vendor.id, r.vendorId));
      const ok =
        v?.status === 'active'
          ? await this.close(r, ['delivered'], 0, {})
          : await this.toTeam(
              r,
              'delivered',
              'A loja foi suspensa antes de o dinheiro ser libertado.',
              now,
            );
      if (ok) done += 1;
    }
    const stuck = new Date(now.getTime() - this.rules.stuckDays * DAY).toISOString();
    for (const r of await due('shipped', sql`${protectedPurchase.shippedAt} < ${stuck}`)) {
      if (await this.toTeam(r, 'shipped', 'Enviada há muito tempo, sem código de entrega.', now))
        done += 1;
    }
    await this.lateReturns(now);
    await this.ledgerProblems();
    return done;
  }

  /**
   * AUD-78: a return past its deadline is put in front of the team, once per
   * step. Nothing is decided here: money only moves by a person's hand.
   */
  private async lateReturns(now: Date): Promise<void> {
    const late = await this.db
      .update(protectedPurchase)
      .set({ returnAlertedAt: now })
      .where(
        and(
          eq(protectedPurchase.status, 'disputed'),
          isNotNull(protectedPurchase.returnRequestedAt),
          isNull(protectedPurchase.returnedAt),
          isNull(protectedPurchase.returnAlertedAt),
          sql`${protectedPurchase.returnDueAt} < ${now.toISOString()}`,
        ),
      )
      .returning();
    for (const r of late) {
      const who = r.returnSentAt === null ? 'buyer_did_not_send' : 'seller_did_not_confirm';
      this.log.warn(`ALERT payment_review return_overdue ref=${r.reference} step=${who}`);
    }
  }

  private async toTeam(r: Row, from: PurchaseStatus, text: string, now: Date): Promise<Row | null> {
    const moved = await this.move(this.db, r.id, [from], {
      status: 'disputed',
      disputedAt: now,
      disputeReason: 'team',
      disputeText: text,
      releaseAt: null,
    });
    if (moved) this.disputed(moved.reference, 'team');
    return moved;
  }

  /**
   * AUD-77: money is stopped until a person decides, so a person is told. The
   * words "ALERT payment_review" set off the alarm that e-mails the team.
   */
  private disputed(reference: string, reason: string): void {
    this.log.warn(`ALERT payment_review purchase_disputed ref=${reference} reason=${reason}`);
  }

  // ── The team ────────────────────────────────────────────────────

  async disputes(): Promise<DisputeView[]> {
    const rows = await this.db
      .select({ p: protectedPurchase, buyer: appUser, shop: vendor, imei: product.imei })
      .from(protectedPurchase)
      .leftJoin(product, eq(product.id, protectedPurchase.productId))
      .innerJoin(appUser, eq(appUser.id, protectedPurchase.buyerUserId))
      .innerJoin(vendor, eq(vendor.id, protectedPurchase.vendorId))
      .where(eq(protectedPurchase.status, 'disputed'))
      .orderBy(protectedPurchase.disputedAt)
      .limit(200);
    const photos = await this.photosOf(rows.map((r) => r.p.id));
    return rows.map(({ p, buyer, shop, imei }) => ({
      ...base(p, photos.get(p.id) ?? []),
      receiverName: p.receiverName,
      receiverPhone: p.receiverPhone,
      commissionCents: p.commissionCents,
      buyerPhone: buyer.phoneE164,
      buyerName: buyer.displayName ?? 'Cliente',
      shopName: shop.displayName,
      shopSlug: shop.slug,
      imei,
      listing: p.listing,
      deliveredWithCode: p.deliveredAt !== null,
      shippedAt: iso(p.shippedAt),
      deliveredAt: iso(p.deliveredAt),
      disputedAt: iso(p.disputedAt),
    }));
  }

  /**
   * BUY-02: the product goes back before the money does. Asked when the fault is
   * the seller's, who pays the carrier. The money stays held; a person still decides.
   */
  async requestReturn(reference: string): Promise<{ returnRequestedAt: string }> {
    const now = new Date();
    const [r] = await this.db
      .update(protectedPurchase)
      .set({
        returnRequestedAt: now,
        returnDueAt: new Date(now.getTime() + this.rules.returnDays * DAY),
        returnAlertedAt: null,
      })
      .where(
        and(
          eq(protectedPurchase.reference, reference),
          eq(protectedPurchase.status, 'disputed'),
          // The buyer has it, by their own account.
          inArray(protectedPurchase.disputeReason, [
            'different',
            'broken',
            'fake',
            'missing',
            'size',
          ]),
          isNull(protectedPurchase.returnRequestedAt),
        ),
      )
      .returning();
    if (!r) {
      throw new ConflictException(
        'Só se pede uma vez, e só quando o comprador tem o produto e a disputa está por decidir.',
      );
    }
    this.log.log(`purchase_return_requested ref=${r.reference}`);
    // BUY-04: nobody is at fault when a size does not fit, so the buyer sends it.
    const size = r.disputeReason === 'size';
    await this.tellSeller(
      r,
      'O produto vai ser devolvido',
      size
        ? `O tamanho não serviu. O comprador envia «${r.productTitle}» e paga o portador. Confirme quando o tiver de volta.`
        : `Combine e pague o portador para ir buscar «${r.productTitle}». Confirme quando o tiver de volta.`,
    );
    await this.tellBuyer(
      r,
      'Devolva o produto',
      size
        ? `Envie «${r.productTitle}» ao vendedor, sem uso e com as etiquetas. O portador é por sua conta; o dinheiro continua guardado.`
        : `Entregue «${r.productTitle}» ao portador que o vendedor enviar. Não paga nada; o dinheiro continua guardado.`,
    );
    return { returnRequestedAt: now.toISOString() };
  }

  /** A person decides: how much goes back to the buyer, and why. */
  async decide(
    reference: string,
    input: { refundCents: number; note: string },
    staffUserId: string | null,
  ): Promise<{ status: PurchaseStatus; refundCents: number; payoutCents: number }> {
    const row = (
      await this.db
        .select()
        .from(protectedPurchase)
        .where(eq(protectedPurchase.reference, reference))
    )[0];
    if (!row) throw new NotFoundException('Compra não encontrada.');
    if (input.refundCents > totalOf(row)) {
      throw new BadRequestException(`Não pode devolver mais do que ${mt(totalOf(row))}.`);
    }
    const r = await this.close(row, ['disputed'], input.refundCents, {
      decisionNote: input.note.trim(),
      decidedBy: staffUserId,
    });
    if (!r) throw new ConflictException('Esta disputa já foi decidida.');
    return { status: r.status, refundCents: r.refundCents ?? 0, payoutCents: r.payoutCents ?? 0 };
  }

  // ── Reading ─────────────────────────────────────────────────────

  async list(token: string | null): Promise<{ enabled: boolean; items: PurchaseView[] }> {
    const userId = await this.auth.requireUserId(token);
    const shops = await this.db
      .select({ id: vendorUser.vendorId })
      .from(vendorUser)
      .where(eq(vendorUser.userId, userId));
    const [bought, sold] = await Promise.all([
      this.db
        .select()
        .from(protectedPurchase)
        .where(eq(protectedPurchase.buyerUserId, userId))
        .orderBy(desc(protectedPurchase.createdAt))
        .limit(100),
      shops.length === 0
        ? []
        : this.db
            .select()
            .from(protectedPurchase)
            .where(
              and(
                inArray(
                  protectedPurchase.vendorId,
                  shops.map((s) => s.id),
                ),
                // An unpaid purchase is nothing the seller has to act on.
                sql`${protectedPurchase.paidAt} is not null`,
              ),
            )
            .orderBy(desc(protectedPurchase.createdAt))
            .limit(100),
    ]);
    const items = await Promise.all([
      ...bought.map((r) => this.view(r, 'buyer')),
      ...sold.map((r) => this.view(r, 'seller')),
    ]);
    // Off, but with purchases already made: they still show, to be finished (AUD-80).
    return {
      enabled: this.rules.mode !== 'off' || items.length > 0,
      items: items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  }

  async get(token: string | null, id: string): Promise<PurchaseView> {
    const { row, side } = await this.mine(token, id);
    return this.view(row, side);
  }

  /** The purchase, if the caller is in it (and on that side); 404 otherwise. */
  private async mine(
    token: string | null,
    id: string,
    want?: Side,
  ): Promise<{ row: Row; side: Side }> {
    // No requireOn here (AUD-80): switching the Compra Protegida off stops new
    // purchases, never the ones already paid for.
    const userId = await this.auth.requireUserId(token);
    const row = UUID.test(id)
      ? (await this.db.select().from(protectedPurchase).where(eq(protectedPurchase.id, id)))[0]
      : undefined;
    const side: Side | null = !row
      ? null
      : row.buyerUserId === userId
        ? 'buyer'
        : row.paidAt !== null && (await this.isMember(row.vendorId, userId))
          ? 'seller'
          : null;
    if (!row || !side || (want && want !== side)) {
      throw new NotFoundException('Compra não encontrada.');
    }
    return { row, side };
  }

  private async view(r: Row, side: Side): Promise<PurchaseView> {
    const [buyer] = await this.db
      .select({ name: appUser.displayName, phone: appUser.phoneE164 })
      .from(appUser)
      .where(eq(appUser.id, r.buyerUserId));
    const [shop] = await this.db
      .select({ name: vendor.displayName })
      .from(vendor)
      .where(eq(vendor.id, r.vendorId));
    const seller = side === 'seller';
    const open = r.closedAt === null;
    const onTheWay = r.status === 'paid' || r.status === 'shipped';
    const photos = (await this.photosOf([r.id])).get(r.id) ?? [];
    return {
      ...base(r, photos),
      sizeReturn: await this.isFashion(r),
      side,
      otherName: seller
        ? (buyer?.name ?? '').trim().split(/\s+/)[0] || 'Cliente'
        : (shop?.name ?? 'Vendedor'),
      receiverName: r.receiverName,
      receiverPhone: open
        ? seller
          ? (r.receiverPhone ?? buyer?.phone ?? null)
          : r.receiverPhone
        : null,
      commissionCents: seller ? r.commissionCents : null,
      payoutCents: seller ? r.payoutCents : null,
      deliveryCode: !seller && onTheWay ? r.deliveryCode : null,
      receiveToken: !seller && onTheWay ? r.receiveToken : null,
    };
  }

  private tellBuyer(r: Row, title: string, body: string): Promise<void> {
    return this.notifications.notifyUser(r.buyerUserId, {
      type: 'purchase',
      title,
      body,
      href: `/compras/${r.id}`,
    });
  }
  private tellSeller(r: Row, title: string, body: string): Promise<void> {
    return this.notifications.notifyVendorOwners(r.vendorId, {
      type: 'purchase',
      title,
      body,
      href: `/compras/${r.id}`,
    });
  }
}

const stale = (): ConflictException =>
  new ConflictException('Esta compra já mudou de estado. Actualize a página.');

const totalOf = (r: Row): number => r.priceCents + r.shippingCents;

function base(r: Row, photos: PhotoRef[]) {
  return {
    id: r.id,
    reference: r.reference,
    status: r.status,
    product: { title: r.productTitle, slug: r.productSlug },
    deliverTo: r.deliverTo,
    receivedBy: r.receivedBy,
    photos,
    priceCents: r.priceCents,
    shippingCents: r.shippingCents,
    totalCents: totalOf(r),
    deliverProvince: r.deliverProvince,
    otherProvince: r.otherProvince,
    refundCents: r.refundCents,
    payoutCents: r.payoutCents,
    shipNote: r.shipNote,
    shipBy: iso(r.shipBy),
    releaseAt: iso(r.releaseAt),
    disputeReason: r.disputeReason,
    disputeText: r.disputeText,
    sellerAnswer: r.sellerAnswer,
    returnRequestedAt: iso(r.returnRequestedAt),
    returnedAt: iso(r.returnedAt),
    returnDueAt: iso(r.returnDueAt),
    returnSentAt: iso(r.returnSentAt),
    returnNote: r.returnNote,
    decisionNote: r.decisionNote,
    simulated: r.simulated,
    createdAt: r.createdAt.toISOString(),
    closedAt: iso(r.closedAt),
  };
}
