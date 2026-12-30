import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { and, count, desc, eq, gt, inArray, ne, or, sql } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db } from '../../db/types.js';
import { aiAppearance, priceOffer, type OfferStatus } from '../../db/schema/deals.js';
import { product, productVariant } from '../../db/schema/catalog.js';
import { appUser } from '../../db/schema/identity.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import { messageBlocked } from '@nhonga/shared';
import { AuthService } from '../auth/auth.service.js';
import { AssistantError, AssistantService } from '../assistant/assistant.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import type { Lang, ProductFilters, ProductListItem, SortKey } from '../catalog/catalog.types.js';
import { DeliveryService } from '../notifications/delivery.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AI_VISIBILITY, FREE_AI_APPEARANCES } from '../subscriptions/plans.js';
import {
  PRIVATE_PRICE_DAYS,
  appearanceNotice,
  counterProblem,
  matchDistrict,
  monthKey,
  mtLabel,
  offerProblem,
  offerSmsText,
  pickTop,
  shouldNotify,
} from './deals-rules.js';

const SORTS: readonly SortKey[] = ['price_asc', 'price_desc', 'newest'];
/** One SMS about proposals per shop in this time (SMS is paid). */
const OFFER_SMS_EVERY_MS = 30 * 60 * 1000;
/** Ranked listings read before the top is picked. */
const CANDIDATES = 40;

export interface AiTopResult {
  /** What the sentence was understood as, for the chips above the results. */
  readonly understood: {
    readonly query: string;
    readonly category?: string;
    readonly province?: string;
    readonly district?: { readonly id: string; readonly name: string };
    readonly place?: string;
    readonly minPriceCents?: number;
    readonly maxPriceCents?: number;
    readonly sort?: string;
  };
  readonly items: ProductListItem[];
  /** Listings that matched before the top was picked. */
  readonly total: number;
  /** False when the AI is not connected: the sentence was searched as words. */
  readonly configured: boolean;
}

export interface OfferView {
  readonly id: string;
  readonly status: OfferStatus | 'expired';
  readonly offerCents: number;
  readonly listPriceCents: number;
  readonly counterCents: number | null;
  /** The price this buyer may pay, while it lasts. */
  readonly privatePriceCents: number | null;
  readonly privateUntil: string | null;
  readonly createdAt: string;
}

export interface IncomingOffer extends OfferView {
  readonly note: string | null;
  readonly buyerName: string;
  readonly product: { readonly slug: string; readonly title: string };
}

export interface AiStatus {
  readonly used: number;
  readonly limit: number;
  /** True with a Pro plan or Visibilidade IA. */
  readonly unlimited: boolean;
  /** Why: 'pro' | 'ai' | null. */
  readonly via: 'pro' | 'ai' | null;
  readonly until: string | null;
  readonly priceCents: number;
}

const hash = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 32);

@Injectable()
export class DealsService {
  private readonly log = new Logger('Deals');

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly auth: AuthService,
    private readonly assistant: AssistantService,
    private readonly catalog: CatalogService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly delivery: DeliveryService | null = null,
  ) {}

  /** The SMS in flight, if any. Making an offer never waits for it. */
  lastOfferSms: Promise<void> = Promise.resolve();

  /**
   * A seller who is not looking at the site or the app does not see a proposal,
   * and the buyer waits for nothing. So a new proposal also goes by SMS to the
   * shop's people. SMS is paid: at most one per shop every 30 minutes, which
   * says "you have proposals", whatever their number; never the buyer's name.
   */
  private async offerSms(offer: {
    id: string;
    vendorId: string;
    offerCents: number;
    title: string;
  }): Promise<void> {
    if (!this.delivery) return;
    const since = new Date(Date.now() - OFFER_SMS_EVERY_MS);
    const [recent] = await this.db
      .select({ n: count() })
      .from(priceOffer)
      .where(
        and(
          eq(priceOffer.vendorId, offer.vendorId),
          ne(priceOffer.id, offer.id),
          gt(priceOffer.createdAt, since),
        ),
      );
    if ((recent?.n ?? 0) > 0) return;
    const people = await this.db
      .select({ phone: appUser.phoneE164 })
      .from(vendorUser)
      .innerJoin(appUser, eq(appUser.id, vendorUser.userId))
      .where(eq(vendorUser.vendorId, offer.vendorId));
    const text = offerSmsText(offer.offerCents, offer.title);
    for (const phone of new Set(people.map((p) => p.phone).filter((p): p is string => !!p))) {
      const res = await this.delivery.sendSms(phone, text);
      // Never the number in full.
      this.log.log(`offer_sms sent=${res.sent} channel=${res.channel} to=…${phone.slice(-3)}`);
    }
  }

  private async userId(token: string | null): Promise<string | null> {
    if (!token) return null;
    try {
      return (await this.auth.me(token)).id;
    } catch {
      return null;
    }
  }

  private async requireUser(token: string | null): Promise<string> {
    const id = await this.userId(token);
    if (!id) throw new UnauthorizedException('Entre na sua conta para continuar.');
    return id;
  }

  private async vendorOfUser(userId: string): Promise<{ id: string; name: string } | null> {
    const row = (
      await this.db
        .select({ id: vendor.id, name: vendor.displayName })
        .from(vendorUser)
        .innerJoin(vendor, eq(vendor.id, vendorUser.vendorId))
        .where(eq(vendorUser.userId, userId))
        .limit(1)
    )[0];
    return row ?? null;
  }

  // ── Modo IA top 5 ───────────────────────────────────────────────

  /**
   * Understand the sentence, rank the matching listings and return the best
   * five. A seller without a paid plan appears here at most three times a
   * month; each viewer counts once per seller per month.
   */
  async aiTop(
    text: string,
    viewer: { token: string | null; ip: string },
    lang: Lang,
  ): Promise<AiTopResult> {
    const sentence = text.replace(/\s+/g, ' ').trim().slice(0, 500);
    if (sentence.length < 2) throw new BadRequestException('Diga o que procura.');

    const ai = await this.assistant
      .searchQuery({ text: sentence }, viewer.ip || 'anon')
      .catch((e: unknown) => {
        // Too many requests is the visitor's to hear about (429), not a fault.
        // With the AI away, the same words go to the ordinary search (SEC-22).
        if (!(e instanceof AssistantError)) throw e;
        if (e.code === 'rate_limited') {
          throw new HttpException({ message: e.message }, HttpStatus.TOO_MANY_REQUESTS);
        }
        if (e.code === 'invalid_input') throw new BadRequestException(e.message);
        this.log.warn(`ai_top_fallback ${e.code}`);
        return { configured: false } as Awaited<ReturnType<AssistantService['searchQuery']>>;
      });
    const configured = ai.configured;
    const districts = configured && ai.place ? await this.catalog.districts() : [];
    const district = configured ? matchDistrict(ai.place, districts, ai.province) : null;
    const sort =
      ai.sort && (SORTS as readonly string[]).includes(ai.sort) ? (ai.sort as SortKey) : undefined;
    const filters: ProductFilters = configured
      ? {
          ...(ai.query ? { q: ai.query } : {}),
          ...(ai.category ? { categorySlug: ai.category } : {}),
          ...(district
            ? { district: district.id, province: district.province }
            : ai.province
              ? { province: ai.province }
              : {}),
          ...(ai.minPriceCents !== undefined ? { minPriceCents: ai.minPriceCents } : {}),
          ...(ai.maxPriceCents !== undefined ? { maxPriceCents: ai.maxPriceCents } : {}),
          ...(sort ? { sort } : {}),
          limit: CANDIDATES,
        }
      : { q: sentence, limit: CANDIDATES };

    const list = await this.catalog.listProductsCached(lang, filters);
    const ranked = list.items.map((item) => ({ item, vendorId: item.vendor.id }));

    const month = monthKey();
    const userId = await this.userId(viewer.token);
    const viewerKey = userId ? `u:${hash(userId)}` : `ip:${hash(`${viewer.ip}|${month}`)}`;
    const vendorIds = [...new Set(ranked.map((r) => r.vendorId))];
    const access = await this.appearanceAccess(vendorIds, month, viewerKey);
    const top = pickTop(ranked, (v) => access.get(v)?.mayAppear ?? true);
    await this.recordAppearances(top, month, viewerKey, access);

    return {
      understood: {
        query: configured ? ai.query : sentence,
        ...(configured && ai.category ? { category: ai.category } : {}),
        ...(district
          ? { district: { id: district.id, name: district.name }, province: district.province }
          : configured && ai.province
            ? { province: ai.province }
            : {}),
        ...(configured && ai.place && !district ? { place: ai.place } : {}),
        ...(configured && ai.minPriceCents !== undefined
          ? { minPriceCents: ai.minPriceCents }
          : {}),
        ...(configured && ai.maxPriceCents !== undefined
          ? { maxPriceCents: ai.maxPriceCents }
          : {}),
        ...(sort ? { sort } : {}),
      },
      items: top.map((t) => t.item),
      total: list.total,
      configured,
    };
  }

  /** For each seller: paid or not, appearances used and whether this viewer
   *  already counted this month. */
  private async appearanceAccess(
    vendorIds: readonly string[],
    month: string,
    viewerKey: string,
  ): Promise<Map<string, { paid: boolean; used: number; mayAppear: boolean }>> {
    const out = new Map<string, { paid: boolean; used: number; mayAppear: boolean }>();
    if (vendorIds.length === 0) return out;
    const [vendors, used, seen] = await Promise.all([
      this.db
        .select({ id: vendor.id, proUntil: vendor.proUntil, aiUntil: vendor.aiUnlimitedUntil })
        .from(vendor)
        .where(inArray(vendor.id, [...vendorIds])),
      this.db
        .select({ id: aiAppearance.vendorId, n: count() })
        .from(aiAppearance)
        .where(and(eq(aiAppearance.month, month), inArray(aiAppearance.vendorId, [...vendorIds])))
        .groupBy(aiAppearance.vendorId),
      this.db
        .select({ id: aiAppearance.vendorId })
        .from(aiAppearance)
        .where(
          and(
            eq(aiAppearance.month, month),
            eq(aiAppearance.viewerKey, viewerKey),
            inArray(aiAppearance.vendorId, [...vendorIds]),
          ),
        ),
    ]);
    const usedBy = new Map(used.map((u) => [u.id, Number(u.n)]));
    const seenBy = new Set(seen.map((s) => s.id));
    const now = Date.now();
    for (const v of vendors) {
      const paid =
        (v.proUntil !== null && v.proUntil.getTime() > now) ||
        (v.aiUntil !== null && v.aiUntil.getTime() > now);
      const n = usedBy.get(v.id) ?? 0;
      out.set(v.id, {
        paid,
        used: n,
        mayAppear: paid || seenBy.has(v.id) || n < FREE_AI_APPEARANCES,
      });
    }
    return out;
  }

  /** Count the appearance once per seller and viewer, and tell free sellers
   *  how many they have left. Best-effort: never fails the search. */
  private async recordAppearances(
    top: ReadonlyArray<{ item: ProductListItem; vendorId: string }>,
    month: string,
    viewerKey: string,
    access: Map<string, { paid: boolean; used: number }>,
  ): Promise<void> {
    const firstBy = new Map<string, string>();
    for (const t of top) if (!firstBy.has(t.vendorId)) firstBy.set(t.vendorId, t.item.id);
    for (const [vendorId, productId] of firstBy) {
      try {
        const inserted = await this.db
          .insert(aiAppearance)
          .values({ vendorId, month, viewerKey, productId })
          .onConflictDoNothing()
          .returning({ id: aiAppearance.id });
        const a = access.get(vendorId);
        if (inserted.length === 0 || !a || a.paid) continue;
        const used = Math.min(a.used + 1, FREE_AI_APPEARANCES);
        if (!shouldNotify(used, FREE_AI_APPEARANCES)) continue;
        const notice = appearanceNotice(
          used,
          FREE_AI_APPEARANCES,
          mtLabel(AI_VISIBILITY.priceCents),
        );
        await this.notifications.notifyVendorOwners(vendorId, {
          type: 'ai_appearance',
          title: notice.title,
          body: notice.body,
          href: '/vender/planos#visibilidade-ia',
        });
      } catch (e) {
        this.log.warn(`appearance not recorded: ${e instanceof Error ? e.message : e}`);
      }
    }
  }

  /** The caller's shop: Modo IA appearances this month and its plan. */
  async aiStatus(token: string | null): Promise<AiStatus> {
    const uid = await this.requireUser(token);
    const v = await this.vendorOfUser(uid);
    if (!v) throw new BadRequestException('Crie a sua loja primeiro.');
    const row = (
      await this.db
        .select({ proUntil: vendor.proUntil, aiUntil: vendor.aiUnlimitedUntil })
        .from(vendor)
        .where(eq(vendor.id, v.id))
    )[0];
    const used = Number(
      (
        await this.db
          .select({ n: count() })
          .from(aiAppearance)
          .where(and(eq(aiAppearance.vendorId, v.id), eq(aiAppearance.month, monthKey())))
      )[0]?.n ?? 0,
    );
    const now = Date.now();
    const pro = row?.proUntil != null && row.proUntil.getTime() > now;
    const aiOn = row?.aiUntil != null && row.aiUntil.getTime() > now;
    return {
      used,
      limit: FREE_AI_APPEARANCES,
      unlimited: pro || aiOn,
      via: pro ? 'pro' : aiOn ? 'ai' : null,
      until: pro ? row!.proUntil!.toISOString() : aiOn ? row!.aiUntil!.toISOString() : null,
      priceCents: AI_VISIBILITY.priceCents,
    };
  }

  // ── Price offers ────────────────────────────────────────────────

  private async listing(idOrSlug: string): Promise<{
    id: string;
    slug: string;
    title: string;
    vendorId: string;
    priceCents: number;
  }> {
    const isUuid = /^[0-9a-f-]{36}$/i.test(idOrSlug);
    const row = (
      await this.db
        .select({
          id: product.id,
          slug: product.slug,
          title: product.titlePt,
          vendorId: product.vendorId,
          status: product.status,
        })
        .from(product)
        .where(
          isUuid
            ? or(eq(product.id, idOrSlug), eq(product.slug, idOrSlug))
            : eq(product.slug, idOrSlug),
        )
        .limit(1)
    )[0];
    if (!row || row.status !== 'active') throw new NotFoundException('Anúncio não encontrado.');
    // The lowest active price, as on the listing card.
    const price = (
      await this.db
        .select({ p: sql<number>`min(${productVariant.priceCents})::bigint` })
        .from(productVariant)
        .where(and(eq(productVariant.productId, row.id), eq(productVariant.isActive, true)))
    )[0];
    const { status: _status, ...rest } = row;
    return { ...rest, priceCents: Number(price?.p ?? 0) };
  }

  private static view(o: typeof priceOffer.$inferSelect): OfferView {
    const now = Date.now();
    const live = o.privateUntil !== null && o.privateUntil.getTime() > now;
    const agreed =
      o.status === 'accepted' ? o.offerCents : o.status === 'countered' ? o.counterCents : null;
    const expired = (o.status === 'accepted' || o.status === 'countered') && !live;
    return {
      id: o.id,
      status: expired ? 'expired' : o.status,
      offerCents: o.offerCents,
      listPriceCents: o.listPriceCents,
      counterCents: o.counterCents,
      privatePriceCents: live ? agreed : null,
      privateUntil: live ? o.privateUntil!.toISOString() : null,
      createdAt: o.createdAt.toISOString(),
    };
  }

  /**
   * Send one offer per listing (from a listing page, or several from the
   * Modo IA top). Each listing answers on its own: one refusal does not stop
   * the others.
   */
  async createOffers(
    token: string | null,
    items: ReadonlyArray<{ productId: string; offerCents: number; note?: string }>,
  ): Promise<Array<{ productId: string; ok: boolean; message?: string; offer?: OfferView }>> {
    const uid = await this.requireUser(token);
    const own = await this.vendorOfUser(uid);
    const out: Array<{ productId: string; ok: boolean; message?: string; offer?: OfferView }> = [];
    for (const it of items) {
      try {
        const l = await this.listing(it.productId);
        if (own && own.id === l.vendorId) {
          throw new ForbiddenException('Não pode fazer uma proposta a um anúncio seu.');
        }
        const problem = offerProblem(it.offerCents, l.priceCents);
        if (problem) throw new BadRequestException(problem);
        const note = (it.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || null;
        if (note && messageBlocked(note)) {
          throw new BadRequestException(
            'A nota tem um contacto ou um pedido que não é permitido. Escreva só sobre o anúncio.',
          );
        }
        const rows = await this.db
          .insert(priceOffer)
          .values({
            productId: l.id,
            vendorId: l.vendorId,
            buyerUserId: uid,
            offerCents: it.offerCents,
            listPriceCents: l.priceCents,
            note,
          })
          .onConflictDoNothing()
          .returning();
        const row = rows[0];
        if (!row) {
          throw new ConflictException(
            'Já tem uma proposta à espera de resposta para este anúncio.',
          );
        }
        await this.notifications.notifyVendorOwners(l.vendorId, {
          type: 'offer',
          title: `Nova proposta: ${mtLabel(it.offerCents)}`,
          body: `Um cliente propõe ${mtLabel(it.offerCents)} por «${l.title}» (preço ${mtLabel(l.priceCents)}). Aceite, recuse ou responda com o seu preço.`,
          href: '/vender/propostas',
        });
        this.lastOfferSms = this.offerSms({
          id: row.id,
          vendorId: l.vendorId,
          offerCents: it.offerCents,
          title: l.title,
        }).catch((e: unknown) => {
          this.log.warn(`offer_sms failed: ${e instanceof Error ? e.message : String(e)}`);
        });
        out.push({ productId: it.productId, ok: true, offer: DealsService.view(row) });
      } catch (e) {
        const message =
          e instanceof Error && 'getStatus' in e
            ? e.message
            : 'Não foi possível enviar a proposta.';
        if (!(e instanceof Error && 'getStatus' in e)) {
          this.log.warn(`offer failed: ${e instanceof Error ? e.message : e}`);
        }
        out.push({ productId: it.productId, ok: false, message });
      }
    }
    return out;
  }

  /** The caller's latest offer on one listing, or null. */
  async myOffer(token: string | null, idOrSlug: string): Promise<OfferView | null> {
    const uid = await this.userId(token);
    if (!uid) return null;
    let l: { id: string };
    try {
      l = await this.listing(idOrSlug);
    } catch {
      return null;
    }
    const row = (
      await this.db
        .select()
        .from(priceOffer)
        .where(and(eq(priceOffer.productId, l.id), eq(priceOffer.buyerUserId, uid)))
        .orderBy(desc(priceOffer.createdAt))
        .limit(1)
    )[0];
    return row ? DealsService.view(row) : null;
  }

  /** Offers on the caller's shop, newest first. */
  async incoming(token: string | null): Promise<IncomingOffer[]> {
    const uid = await this.requireUser(token);
    const v = await this.vendorOfUser(uid);
    if (!v) return [];
    const rows = await this.db
      .select({
        offer: priceOffer,
        slug: product.slug,
        title: product.titlePt,
        buyer: appUser.displayName,
      })
      .from(priceOffer)
      .innerJoin(product, eq(product.id, priceOffer.productId))
      .innerJoin(appUser, eq(appUser.id, priceOffer.buyerUserId))
      .where(eq(priceOffer.vendorId, v.id))
      .orderBy(desc(priceOffer.createdAt))
      .limit(100);
    return rows.map((r) => ({
      ...DealsService.view(r.offer),
      note: r.offer.note,
      // First name only: enough to recognise the person in a conversation.
      buyerName: (r.buyer ?? '').trim().split(/\s+/)[0] || 'Cliente',
      product: { slug: r.slug, title: r.title },
    }));
  }

  /** The seller accepts, declines or answers with their own price. */
  async respond(
    token: string | null,
    offerId: string,
    action: 'accept' | 'decline' | 'counter',
    counterCents?: number,
  ): Promise<OfferView> {
    const uid = await this.requireUser(token);
    const v = await this.vendorOfUser(uid);
    if (!v) throw new ForbiddenException('Esta proposta não é para a sua loja.');
    const o = (
      await this.db
        .select()
        .from(priceOffer)
        .where(
          and(
            /^[0-9a-f-]{36}$/i.test(offerId) ? eq(priceOffer.id, offerId) : sql`false`,
            eq(priceOffer.vendorId, v.id),
          ),
        )
    )[0];
    if (!o) throw new NotFoundException('Proposta não encontrada.');
    if (o.status !== 'pending') throw new ConflictException('Esta proposta já foi respondida.');
    if (action === 'counter') {
      const problem = counterProblem(counterCents ?? 0, o.offerCents, o.listPriceCents);
      if (problem) throw new BadRequestException(problem);
    }
    const now = new Date();
    const until = new Date(now.getTime() + PRIVATE_PRICE_DAYS * 86_400_000);
    const status: OfferStatus =
      action === 'accept' ? 'accepted' : action === 'counter' ? 'countered' : 'declined';
    const updated = (
      await this.db
        .update(priceOffer)
        .set({
          status,
          respondedAt: now,
          ...(action === 'counter' ? { counterCents: counterCents! } : {}),
          ...(action === 'decline' ? {} : { privateUntil: until }),
        })
        .where(and(eq(priceOffer.id, o.id), eq(priceOffer.status, 'pending')))
        .returning()
    )[0];
    if (!updated) throw new ConflictException('Esta proposta já foi respondida.');

    const p = (
      await this.db
        .select({ slug: product.slug, title: product.titlePt })
        .from(product)
        .where(eq(product.id, o.productId))
    )[0];
    const what = p ? `«${p.title}»` : 'o anúncio';
    const n =
      action === 'accept'
        ? {
            title: `Proposta aceite: ${mtLabel(o.offerCents)}`,
            body: `${v.name} aceitou ${mtLabel(o.offerCents)} por ${what}. Este preço é só para si durante ${PRIVATE_PRICE_DAYS} dias. Fale com o vendedor para combinar.`,
          }
        : action === 'counter'
          ? {
              title: `Novo preço para si: ${mtLabel(counterCents!)}`,
              body: `${v.name} propõe ${mtLabel(counterCents!)} por ${what}, só para si durante ${PRIVATE_PRICE_DAYS} dias. Fale com o vendedor para combinar.`,
            }
          : {
              title: 'Proposta não aceite',
              body: `${v.name} não aceitou ${mtLabel(o.offerCents)} por ${what}. Pode fazer outra proposta.`,
            };
    await this.notifications.notifyUser(o.buyerUserId, {
      type: 'offer',
      ...n,
      href: p ? `/produto/${p.slug}` : '/',
    });
    return DealsService.view(updated);
  }
}
