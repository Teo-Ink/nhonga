import {
  BrowseCache,
  RedisBrowseCache,
  browseCacheTtlMs,
  type BrowseStore,
} from './browse-cache.js';
import { REDIS, type RedisClient } from '../../common/redis.module.js';
import { BrowseBus } from './browse-bus.js';
import { takeImei } from './imei.js';
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { and, asc, desc, eq, inArray, ne, or, sql, type SQL } from 'drizzle-orm';
import { DB, SQL as SQL_CLIENT, type Sql } from '../../db/database.module.js';
import { listingReport } from '../../db/schema/reports.js';
import {
  category,
  categoryAttribute,
  product,
  productImage,
  productVariant,
} from '../../db/schema/catalog.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import { dailyListingCap, limitsFor, RESTRICTED_ROOT_SLUGS } from '../subscriptions/plans.js';
import { district, province } from '../../db/schema/identity.js';
import { AiModerationService } from '../moderation/ai-moderation.service.js';
import type { PhotoCheck } from '../moderation/photo-moderator.js';
import { MediaService } from '../media/media.service.js';
import { AuthService, type AuthUser } from '../auth/auth.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { FavoritesService } from '../favorites/favorites.service.js';
import type { Db } from '../../db/types.js';
import {
  SQL_ACCENTS_FROM,
  SQL_ACCENTS_TO,
  buildVocabulary,
  correctTokens,
  expandToken,
  inflections,
  normalise,
  scoreListing,
  termRegex,
  tokenize,
} from './search-text.js';
import { checkPrice, hintFrom, wordSets, type PriceCheck, type PriceHint } from './price-hint.js';
import { grantEarned, rewardFirstListing } from '../auth/referral-rewards.js';
import {
  buildOptions,
  headlineVariant,
  pickText,
  contactAvailability,
  sellerContact,
  toImageDto,
  toListItem,
  toVariantDto,
  type ImageRow,
  type VariantRow,
} from './catalog.mappers.js';
import type {
  CategoryAttributeDto,
  Lang,
  ProductDetail,
  ProductFilters,
  ProductListItem,
  ProductListResponse,
  SortKey,
} from './catalog.types.js';
import { MAX_LIST_IDS } from './catalog.types.js';

/** Allowed listing-report reasons (trust & safety). */
export const REPORT_REASONS = [
  'fraud',
  'prohibited',
  'spam',
  'wrong_category',
  'offensive',
  'other',
] as const;

/** Categories where similar listings are alike enough to compare prices. */
const CHECKED_PRICES: readonly string[] = ['telemoveis'];

@Injectable()
export class CatalogService implements OnModuleInit, OnModuleDestroy {
  /** Tells the other API tasks about a write when there is no Redis. */
  private readonly bus: BrowseBus | null;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly media: MediaService,
    private readonly auth: AuthService,
    private readonly notifications: NotificationsService,
    private readonly favorites: FavoritesService,
    // Optional so a service built by hand in a test works without it.
    @Optional() @Inject(REDIS) redis?: RedisClient | null,
    // The raw Postgres client, for LISTEN/NOTIFY between API tasks.
    @Optional() @Inject(SQL_CLIENT) sqlClient?: Sql,
    // AI-09: photo checks and the AI reading of new listings (optional in tests).
    @Optional()
    @Inject(AiModerationService)
    private readonly moderation?: AiModerationService | null,
  ) {
    // Public catalogue answers are kept for a few seconds (ARC-01):
    //  - with Redis, in Redis, shared by every API task;
    //  - without it, in this task's memory, and a write is announced to the
    //    other tasks through Postgres so they forget theirs at once. This is
    //    the arrangement that costs nothing extra to run.
    const ttl = browseCacheTtlMs(process.env['CATALOG_CACHE_SECONDS']);
    const warn = (m: string) => new Logger('Catalog').warn(m);
    this.browse = redis
      ? new RedisBrowseCache<unknown>(redis, ttl, warn)
      : new BrowseCache<unknown>(ttl);
    this.bus = !redis && sqlClient && ttl > 0 ? new BrowseBus(sqlClient, warn) : null;
  }

  /** Another task changed the catalogue: forget what this one remembers. */
  async onModuleInit(): Promise<void> {
    await this.bus?.start(() => this.browse.clear());
  }

  async onModuleDestroy(): Promise<void> {
    await this.bus?.stop();
  }

  private readonly browse: BrowseStore<unknown>;

  /**
   * Create a listing from the seller form ("Publicar"). Needs a verified
   * session (P0-02); the listing goes under the seller's own shop, created on
   * their first listing, with a daily ceiling per shop.
   */
  /** Listings this shop has ever created (any status). */
  private async listingsEver(vendorId: string): Promise<number> {
    const rows = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(product)
      .where(eq(product.vendorId, vendorId));
    return rows[0]?.n ?? 0;
  }

  /** Listings this shop created in the last 24 hours (any status). */
  private async listingsCreatedToday(vendorId: string): Promise<number> {
    const rows = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(product)
      .where(
        and(
          eq(product.vendorId, vendorId),
          sql`${product.createdAt} > now() - interval '24 hours'`,
        ),
      );
    return rows[0]?.n ?? 0;
  }

  /**
   * What similar listings ask (GROW-06): the middle half of the prices of
   * active listings in this category (and below it) whose text has the
   * title's words. Null when there are too few to say.
   */
  async priceHint(categorySlug: string, title: string): Promise<PriceHint | null> {
    const tokens = tokenize(title);
    for (const words of wordSets(tokens)) {
      const conds = words.map(
        (w) =>
          sql`(${sql.join(
            expandToken(w).map((a) => sql`p.search_doc ~ ${termRegex(a)}`),
            sql` or `,
          )})`,
      );
      const rows = (await this.db.execute(sql`
        with recursive tree as (
          select id from category where slug = ${categorySlug}
          union all
          select c.id from category c join tree t on c.parent_id = t.id
        )
        select p.display_price_cents as price
        from product p
        where p.status in ('active', 'sold')
          and p.display_price_cents > 0
          and p.category_id in (select id from tree)
          and p.created_at > now() - interval '365 days'
          and ${sql.join(conds, sql` and `)}
        limit 500
      `)) as unknown as Array<{ price: number }>;
      const hint = hintFrom(rows.map((r) => Number(r.price)));
      if (hint) return hint;
    }
    return null;
  }

  /** This phone's price beside similar phones in the same condition (TRUST-02). */
  async priceCheck(slug: string): Promise<PriceCheck | null> {
    const p = (
      await this.db
        .select({
          id: product.id,
          price: product.displayPriceCents,
          attributes: product.attributes,
          cat: category.slug,
          catId: category.id,
        })
        .from(product)
        .innerJoin(category, eq(product.categoryId, category.id))
        .where(and(eq(product.slug, slug), eq(product.status, 'active')))
        .limit(1)
    )[0];
    const state = p?.attributes['Estado'];
    // New and used cannot be compared, so without a condition nothing is said.
    if (!p || !state || !CHECKED_PRICES.includes(p.cat)) return null;
    const brand = p.attributes['marca']?.trim();
    const model = p.attributes['modelo']?.trim();
    if (!brand || !model) return null;
    // The very same brand and model, by its fields: by words, an iPhone 11 and
    // an iPhone 15 would be "similar". The brand may be repeated in the model.
    const name = (v: SQL): SQL =>
      sql`regexp_replace(regexp_replace(lower(${v}), '^(samsung|apple|iphone|tecno|infinix|itel|xiaomi|huawei|nokia)\\s+', ''), '[^a-z0-9]', '', 'g')`;
    const rows = await this.db
      .select({ price: product.displayPriceCents })
      .from(product)
      .where(
        and(
          eq(product.categoryId, p.catId),
          ne(product.id, p.id),
          inArray(product.status, ['active', 'sold']),
          sql`${product.createdAt} > now() - interval '180 days'`,
          sql`${product.attributes}->>'marca' = ${brand}`,
          sql`(${product.attributes}->>'Estado' like 'Usado%') = ${state.startsWith('Usado')}`,
          sql`${name(sql`${product.attributes}->>'modelo'`)} = ${name(sql`${model}::text`)}`,
        ),
      )
      .limit(500);
    const hint = hintFrom(rows.map((r) => Number(r.price)));
    return checkPrice(p.price, hint);
  }

  /** New listings this shop may create in 24 hours: more on a paid plan (GROW-07). */
  private async dailyCap(vendorId: string): Promise<number> {
    const shop = (
      await this.db
        .select({ proPlan: vendor.proPlan, proUntil: vendor.proUntil })
        .from(vendor)
        .where(eq(vendor.id, vendorId))
        .limit(1)
    )[0];
    const { plan } = limitsFor(shop?.proPlan, shop?.proUntil);
    return dailyListingCap(plan?.code ?? null, listingsPerDay());
  }

  /**
   * A shop's catalogue from a spreadsheet (GROW-07): each row is published as
   * if typed in the form, with the same checks and limits. A limit stops the
   * import there; the answer says, row by row, what was published.
   */
  async importListings(
    rows: ReadonlyArray<{
      title: string;
      category: string;
      description?: string;
      priceCents: number;
      districtId?: string;
      attributes?: Record<string, string>;
    }>,
    sessionToken: string | null,
  ): Promise<{
    created: number;
    results: Array<{ row: number; ok: boolean; slug: string | null; error: string | null }>;
  }> {
    const results: Array<{ row: number; ok: boolean; slug: string | null; error: string | null }> =
      [];
    let stop: string | null = null;
    try {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]!;
        if (stop) {
          results.push({ row: i + 1, ok: false, slug: null, error: stop });
          continue;
        }
        try {
          const out = await this.createListingImpl(
            {
              title: r.title,
              categorySlug: r.category,
              priceCents: r.priceCents,
              stock: 1,
              photos: [],
              ...(r.description ? { description: r.description } : {}),
              ...(r.districtId ? { districtId: r.districtId } : {}),
              ...(r.attributes ? { attributes: r.attributes } : {}),
            },
            sessionToken,
          );
          results.push({ row: i + 1, ok: true, slug: out.slug, error: null });
        } catch (e) {
          if (e instanceof UnauthorizedException) throw e;
          const body = e instanceof HttpException ? e.getResponse() : null;
          const code = body && typeof body === 'object' ? (body as { code?: string }).code : null;
          const message =
            body &&
            typeof body === 'object' &&
            typeof (body as { message?: unknown }).message === 'string'
              ? (body as { message: string }).message
              : 'Não foi possível publicar esta linha.';
          if (code === 'phone_required') throw e;
          results.push({ row: i + 1, ok: false, slug: null, error: message });
          if (code === 'listing_limit' || code === 'daily_limit') stop = message;
        }
      }
    } finally {
      this.invalidateBrowse();
    }
    return { created: results.filter((r) => r.ok).length, results };
  }

  /**
   * Nhonga Pro limits (PRO-01): how many active listings a shop may have, how
   * many of them in Vehicles and Real estate, and photos per listing. Posting
   * stays free; the limit only stops one seller flooding a category.
   */
  private async assertWithinPlan(
    vendorId: string,
    categoryId: string,
    photoCount: number,
    /** Editing: this listing is already counted, and keeps the photos it has. */
    edit?: { productId: string; hadPhotos: number },
    photosOnly = false,
    db: Db = this.db,
  ): Promise<void> {
    const shop = (
      await db
        .select({ proPlan: vendor.proPlan, proUntil: vendor.proUntil })
        .from(vendor)
        .where(eq(vendor.id, vendorId))
        .limit(1)
    )[0];
    const limits = limitsFor(shop?.proPlan, shop?.proUntil);
    const deny = (code: string, message: string): never => {
      throw new HttpException({ code, message }, HttpStatus.FORBIDDEN);
    };
    if (photoCount > Math.max(limits.photoLimit, edit?.hadPhotos ?? 0)) {
      deny('photo_limit', `O seu plano aceita até ${limits.photoLimit} fotografias por anúncio.`);
    }
    if (photosOnly || (limits.listingLimit === null && limits.restrictedLimit === null)) return;
    const slugs = sql.join(
      RESTRICTED_ROOT_SLUGS.map((x) => sql`${x}`),
      sql`, `,
    );
    const rows = (await db.execute(sql`
      with recursive tree as (
        select id, slug as root_slug from category where parent_id is null
        union all
        select c.id, t.root_slug from category c join tree t on c.parent_id = t.id
      )
      select
        (select count(*)::int from product p
          where p.vendor_id = ${vendorId} and p.status = 'active') as total,
        (select count(*)::int from product p join tree t on t.id = p.category_id
          where p.vendor_id = ${vendorId} and p.status = 'active'
            and p.id is distinct from ${edit?.productId ?? null}::uuid
            and t.root_slug in (${slugs})) as restricted,
        exists (select 1 from tree t
          where t.id = ${categoryId} and t.root_slug in (${slugs})) as is_restricted
    `)) as unknown as Array<{ total: number; restricted: number; is_restricted: boolean }>;
    const r = rows[0] ?? { total: 0, restricted: 0, is_restricted: false };
    if (!edit && limits.listingLimit !== null && Number(r.total) >= limits.listingLimit) {
      deny(
        'listing_limit',
        `Tem ${limits.listingLimit} anúncios activos, o limite do seu plano. Marque um como vendido ou veja os planos Nhonga Pro.`,
      );
    }
    if (
      r.is_restricted &&
      limits.restrictedLimit !== null &&
      Number(r.restricted) >= limits.restrictedLimit
    ) {
      deny(
        'category_limit',
        `O seu plano permite ${limits.restrictedLimit} anúncios activos em Viaturas e Imóveis. Veja os planos Nhonga Pro.`,
      );
    }
  }

  /**
   * One change at a time to what a shop has on the site (AUD-66): the plan is
   * checked and the listing goes live under the same lock, so taps sent
   * together cannot all pass the check. `write` must use the `tx` it is given.
   */
  private async underPlanLock(
    vendorId: string,
    check: (tx: Db) => Promise<void>,
    write: (tx: Db) => Promise<void>,
  ): Promise<void> {
    await this.db.transaction(async (t) => {
      const tx = t as unknown as Db;
      await tx.select({ id: vendor.id }).from(vendor).where(eq(vendor.id, vendorId)).for('update');
      await check(tx);
      await write(tx);
    });
  }

  /** @internal use createListing(): it also refreshes the public lists. */
  async createListingImpl(
    input: {
      title: string;
      categorySlug: string;
      description?: string;
      priceCents: number;
      stock?: number;
      photos?: string[];
      shopName?: string;
      /** Where the item is; defaults to the seller's own district. */
      districtId?: string;
      /** Category fields plus "Estado" and "Negociável" (UX-16). */
      attributes?: Record<string, string>;
    },
    sessionToken?: string | null,
  ): Promise<{ id: string; slug: string; status: 'active' | 'pending_review' }> {
    // Publishing needs a verified account (P0-02): every listing belongs to a
    // person who confirmed their number, which is what makes a scam traceable
    // and a ban stick. The seller's shop is created on their first listing.
    let user: AuthUser;
    try {
      user = await this.auth.me(sessionToken ?? null);
    } catch {
      throw new UnauthorizedException({
        message: 'Inicie sessão para publicar o anúncio.',
        code: 'login_required',
      });
    }
    const title = input.title.trim();
    if (title.length < 3) throw new BadRequestException({ message: 'O título é demasiado curto.' });
    if (!Number.isFinite(input.priceCents) || input.priceCents < 0) {
      throw new BadRequestException({ message: 'O preço não é válido.' });
    }

    const cat = (
      await this.db
        .select({ id: category.id })
        .from(category)
        .where(eq(category.slug, input.categorySlug))
        .limit(1)
    )[0];
    if (!cat) throw new BadRequestException({ message: 'Escolha uma categoria da lista.' });

    // Buyers reach a seller by phone or WhatsApp, so selling needs a confirmed
    // number. An account opened with Google/Facebook confirms one here (AUTH-10).
    if (user.phoneE164 === null || !user.phoneVerified) {
      throw new HttpException(
        {
          code: 'phone_required',
          message: 'Confirme o seu número de telefone para publicar anúncios.',
        },
        HttpStatus.FORBIDDEN,
      );
    }
    // The place must be a real district; an unknown id is a client bug, not a
    // reason to publish the ad somewhere else.
    let districtId: string | null = null;
    if (input.districtId) {
      const d = (
        await this.db
          .select({ id: district.id })
          .from(district)
          .where(eq(district.id, asUuidOrNil(input.districtId)))
          .limit(1)
      )[0];
      if (!d) throw new BadRequestException({ message: 'Escolha um distrito da lista.' });
      districtId = d.id;
    }
    const vendorId = await this.ensureUserVendor(user, input.shopName, districtId);
    const today = await this.listingsCreatedToday(vendorId);
    const cap = await this.dailyCap(vendorId);
    if (today >= cap) {
      throw new HttpException(
        {
          message: `Chegou ao limite de ${cap} anúncios por dia. Tente amanhã.`,
          code: 'daily_limit',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    await this.assertWithinPlan(vendorId, cat.id, input.photos?.length ?? 0);
    const { imei, rest: attributes } = takeImei(input.attributes);
    const slug = await this.uniqueSlug(title);
    const productId = randomUUID();
    const firstListing = (await this.listingsEver(vendorId)) === 0;

    await this.underPlanLock(
      vendorId,
      (tx) => this.assertWithinPlan(vendorId, cat.id, 0, undefined, false, tx),
      async (tx) => {
        await tx.insert(product).values({
          id: productId,
          vendorId,
          categoryId: cat.id,
          slug,
          titlePt: title.slice(0, 140),
          titleEn: null,
          descriptionPt: (input.description ?? '').slice(0, 4000),
          attributes: cleanAttributes(attributes),
          imei,
          districtId,
          status: 'active',
          publishedAt: new Date(),
        });

        await tx.insert(productVariant).values({
          id: randomUUID(),
          productId,
          sku: `USR-${slug.slice(0, 20)}`.toUpperCase(),
          options: {},
          priceCents: Math.trunc(input.priceCents),
          stockQuantity: Number.isFinite(input.stock) ? Math.max(0, Math.trunc(input.stock!)) : 1,
          isActive: true,
        });
      },
    );

    const photos = (input.photos ?? []).slice(0, 20);
    let sort = 0;
    const photoChecks: PhotoCheck[] = [];
    for (const dataUrl of photos) {
      try {
        // AI-09: a photo the check blocks is never stored or shown.
        const check = await this.checkPhoto(dataUrl);
        if (check) photoChecks.push(check);
        if (check?.verdict === 'block') continue;
        const mediaId = await this.media.storeDataUrl(dataUrl);
        await this.db.insert(productImage).values({
          id: randomUUID(),
          productId,
          s3Key: `/api/media/${mediaId}`,
          width: 1024,
          height: 768,
          altText: title.slice(0, 140),
          sortOrder: sort++,
        });
      } catch {
        // Skip an unparseable/oversized photo rather than failing the listing.
      }
    }
    // No photo uploaded → a generated placeholder so cards still render.
    if (sort === 0) {
      await this.db.insert(productImage).values({
        id: randomUUID(),
        productId,
        s3Key: `/ph?t=${encodeURIComponent(title)}`,
        width: 640,
        height: 480,
        altText: title.slice(0, 140),
        sortOrder: 0,
      });
    }

    // GROW-08: a friend's first listing earns whoever invited them a highlight.
    if (firstListing) await rewardFirstListing(this.db, user.id).catch(() => {});
    // TRUST-01: one phone cannot be on sale in two shops. The team is told.
    if (imei) {
      const twin = await this.db
        .select({ id: product.id })
        .from(product)
        .where(
          and(eq(product.imei, imei), ne(product.vendorId, vendorId), eq(product.status, 'active')),
        )
        .limit(1);
      if (twin.length > 0) {
        photoChecks.push({
          verdict: 'review',
          reasons: ['IMEI igual ao de outro anúncio'],
          checked: true,
        });
      }
    }
    // AI-09: rules and AI read the listing; high risk hides it until the team looks.
    const review = this.moderation
      ? await this.moderation.reviewListing(productId, photoChecks)
      : { action: 'publish' as const };
    return { id: productId, slug, status: review.action === 'hold' ? 'pending_review' : 'active' };
  }

  /** The photo check for a data URL, or null when it cannot be decoded. */
  private async checkPhoto(dataUrl: string): Promise<PhotoCheck | null> {
    if (!this.moderation) return null;
    const m = /^data:[^;,]+;base64,(.+)$/.exec(dataUrl);
    if (!m?.[1]) return null;
    return this.moderation.checkPhoto(Buffer.from(m[1], 'base64'));
  }

  /** The vendor ids the signed-in user owns/manages (for ownership checks). */
  private async userVendorIds(sessionToken: string | null): Promise<string[]> {
    if (!sessionToken) return [];
    let user: AuthUser;
    try {
      user = await this.auth.me(sessionToken);
    } catch {
      return [];
    }
    const rows = await this.db
      .select({ vendorId: vendorUser.vendorId })
      .from(vendorUser)
      .where(eq(vendorUser.userId, user.id));
    return rows.map((r) => r.vendorId);
  }

  /** Public shop detail: header, trust signals, contact and simple stats. */
  async getShop(slug: string): Promise<{
    slug: string;
    displayName: string;
    isVerified: boolean;
    isPro: boolean;
    /** "Loja fundadora" number (GROW-09), or null. */
    founderNumber: number | null;
    ratingAvg: number | null;
    ratingCount: number;
    location: string | null;
    memberSince: string;
    activeCount: number;
    soldCount: number;
    whatsapp: string | null;
    phone: string | null;
    contact: { whatsapp: boolean; phone: boolean; hint: string | null };
  } | null> {
    const v = (
      await this.db
        .select({
          id: vendor.id,
          slug: vendor.slug,
          name: vendor.displayName,
          status: vendor.status,
          proUntil: vendor.proUntil,
          founderNumber: vendor.founderNumber,
          ratingAvg: vendor.ratingAvg,
          ratingCount: vendor.ratingCount,
          createdAt: vendor.createdAt,
          whatsapp: vendor.whatsapp,
          contactPhone: vendor.contactPhone,
          showWhatsapp: vendor.showWhatsapp,
          showPhone: vendor.showPhone,
          districtName: district.name,
        })
        .from(vendor)
        .leftJoin(district, eq(vendor.districtId, district.id))
        .where(eq(vendor.slug, slug))
        .limit(1)
    )[0];
    if (!v || v.status === 'suspended') return null;

    const counts = await this.db
      .select({ status: product.status, n: sql<number>`count(*)::int` })
      .from(product)
      .where(eq(product.vendorId, v.id))
      .groupBy(product.status);
    const activeCount = counts.find((c) => c.status === 'active')?.n ?? 0;
    const soldCount = counts.find((c) => c.status === 'sold')?.n ?? 0;
    const contact = contactAvailability({
      whatsapp: v.whatsapp,
      contactPhone: v.contactPhone,
      showWhatsapp: v.showWhatsapp,
      showPhone: v.showPhone,
    });

    return {
      slug: v.slug,
      displayName: v.name,
      isVerified: v.status === 'active',
      isPro: v.proUntil !== null && v.proUntil.getTime() > Date.now(),
      founderNumber: v.founderNumber,
      ratingAvg: v.ratingAvg === null ? null : Number(v.ratingAvg),
      ratingCount: v.ratingCount,
      location: v.districtName,
      memberSince: v.createdAt.toISOString(),
      activeCount,
      soldCount,
      whatsapp: null,
      phone: null,
      contact,
    };
  }

  /**
   * The seller's numbers for one listing or shop (PRIV-01). Public pages carry
   * only which channels exist; the digits are handed out here, one request at
   * a time and rate limited, so the catalogue cannot be harvested for phone
   * numbers. Asking through a listing counts as a contact for the seller.
   */
  async revealContact(input: {
    productSlug?: string;
    vendorSlug?: string;
  }): Promise<{ whatsapp: string | null; phone: string | null }> {
    const cols = {
      whatsapp: vendor.whatsapp,
      contactPhone: vendor.contactPhone,
      showWhatsapp: vendor.showWhatsapp,
      showPhone: vendor.showPhone,
    };
    const row = input.productSlug
      ? (
          await this.db
            .select(cols)
            .from(product)
            .innerJoin(vendor, eq(product.vendorId, vendor.id))
            .where(and(eq(product.slug, input.productSlug), eq(product.status, 'active')))
            .limit(1)
        )[0]
      : (
          await this.db
            .select(cols)
            .from(vendor)
            .where(and(eq(vendor.slug, input.vendorSlug ?? ''), ne(vendor.status, 'suspended')))
            .limit(1)
        )[0];
    if (!row) throw new NotFoundException({ message: 'Anúncio ou loja não encontrados.' });
    if (input.productSlug) await this.recordEvent(input.productSlug, 'contact');
    return sellerContact(row);
  }

  /** The signed-in seller's own listings — all statuses (active/sold/archived),
   *  for the "A minha loja" panel, so they can manage each one. */
  async mineProducts(
    sessionToken: string | null,
    lang: Lang,
  ): Promise<{
    shop: { slug: string; displayName: string } | null;
    stats: {
      active: number;
      sold: number;
      views: number;
      contacts: number;
      ratingAvg: number | null;
      ratingCount: number;
    };
    items: {
      id: string;
      slug: string;
      title: string;
      priceCents: number;
      imageUrl: string | null;
      status: string;
      inStock: boolean;
      views: number;
      contacts: number;
      categorySlug: string;
      categoryName: string;
      featured: boolean;
      featuredUntil: string | null;
    }[];
  }> {
    const empty = {
      active: 0,
      sold: 0,
      views: 0,
      contacts: 0,
      ratingAvg: null as number | null,
      ratingCount: 0,
    };
    const shop = await this.myShop(sessionToken);
    const vids = await this.userVendorIds(sessionToken);
    if (!shop || vids.length === 0) return { shop, stats: empty, items: [] };

    const rows = await this.db
      .select({
        id: product.id,
        slug: product.slug,
        titlePt: product.titlePt,
        titleEn: product.titleEn,
        status: product.status,
        views: product.viewCount,
        contacts: product.contactCount,
        catSlug: category.slug,
        catPt: category.namePt,
        catEn: category.nameEn,
        featuredUntil: product.featuredUntil,
      })
      .from(product)
      .innerJoin(category, eq(product.categoryId, category.id))
      .where(
        and(
          inArray(product.vendorId, vids),
          inArray(product.status, ['active', 'sold', 'archived']),
        ),
      )
      .orderBy(desc(product.updatedAt));

    const ids = rows.map((r) => r.id);
    const variants = await this.variantsFor(ids);
    const images = await this.primaryImageFor(ids);
    const items = rows.map((r) => {
      const active = (variants.get(r.id) ?? []).filter((v) => v.isActive);
      const head = headlineVariant(active);
      return {
        id: r.id,
        slug: r.slug,
        title: pickText(r.titlePt, r.titleEn, lang),
        priceCents: head?.priceCents ?? 0,
        imageUrl: images.get(r.id)?.url ?? null,
        status: r.status,
        inStock: active.some((v) => v.stockQuantity > 0),
        views: r.views,
        contacts: r.contacts,
        categorySlug: r.catSlug,
        categoryName: pickText(r.catPt, r.catEn, lang),
        featured: r.featuredUntil != null && r.featuredUntil.getTime() > Date.now(),
        featuredUntil: r.featuredUntil ? r.featuredUntil.toISOString() : null,
      };
    });

    const rating = (
      await this.db
        .select({ avg: vendor.ratingAvg, count: vendor.ratingCount })
        .from(vendor)
        .where(eq(vendor.id, vids[0]!))
        .limit(1)
    )[0];
    const stats = {
      active: rows.filter((r) => r.status === 'active').length,
      sold: rows.filter((r) => r.status === 'sold').length,
      views: rows.reduce((n, r) => n + (r.views ?? 0), 0),
      contacts: rows.reduce((n, r) => n + (r.contacts ?? 0), 0),
      ratingAvg: rating?.avg ? Number(rating.avg) : null,
      ratingCount: rating?.count ?? 0,
    };
    return { shop, stats, items };
  }

  /** Change one of the seller's listings between active / sold / archived. */
  /** @internal use setListingStatus(): it also refreshes the public lists. */
  async setListingStatusImpl(
    id: string,
    status: 'active' | 'sold' | 'archived',
    sessionToken: string | null,
  ): Promise<{ ok: true; status: string }> {
    const vendorIds = await this.userVendorIds(sessionToken);
    const prod = (
      await this.db
        .select({
          vendorId: product.vendorId,
          status: product.status,
          categoryId: product.categoryId,
        })
        .from(product)
        .where(eq(product.id, id))
        .limit(1)
    )[0];
    if (!prod) throw new NotFoundException({ message: 'Anúncio não encontrado.' });
    if (!vendorIds.includes(prod.vendorId)) {
      throw new ForbiddenException({ message: 'Este anúncio não é seu.' });
    }
    // AI-09: a listing in review goes live only by the team's decision.
    if (prod.status === 'pending_review' && status !== 'archived') {
      throw new ForbiddenException({
        message:
          'Este anúncio está em revisão pela equipa do Nhonga. Será publicado depois de revisto.',
        code: 'pending_review',
      });
    }
    // GROW-03: a listing the team took down stays down.
    if (prod.status === 'suspended') {
      throw new ForbiddenException({
        message: 'Este anúncio foi retirado pela equipa do Nhonga. Fale com o apoio.',
        code: 'suspended',
      });
    }
    if (status === 'active' && prod.status !== 'active') {
      // AUD-42: archiving a held listing, or editing it while archived, must
      // not be a way around the team's review: it goes back to their queue.
      if (await this.moderation?.isHeld(id)) {
        await this.db
          .update(product)
          .set({ status: 'pending_review', updatedAt: new Date() })
          .where(eq(product.id, id));
        throw new ForbiddenException({
          message:
            'Este anúncio está em revisão pela equipa do Nhonga. Será publicado depois de revisto.',
          code: 'pending_review',
        });
      }
      // AUD-43: publishing again counts for the plan, like a new listing.
      await this.underPlanLock(
        prod.vendorId,
        (tx) => this.assertWithinPlan(prod.vendorId, prod.categoryId, 0, undefined, false, tx),
        async (tx) => {
          await tx.update(product).set({ status, updatedAt: new Date() }).where(eq(product.id, id));
        },
      );
      return { ok: true, status };
    }
    await this.db.update(product).set({ status, updatedAt: new Date() }).where(eq(product.id, id));
    return { ok: true, status };
  }

  /** Edit one of the seller's own listings. */
  /** @internal use updateListing(): it also refreshes the public lists. */
  async updateListingImpl(
    id: string,
    input: {
      title?: string;
      categorySlug?: string;
      description?: string;
      priceCents?: number;
      stock?: number;
      photos?: string[];
    },
    sessionToken: string | null,
  ): Promise<{ slug: string }> {
    const vendorIds = await this.userVendorIds(sessionToken);
    const prod = (
      await this.db
        .select({
          id: product.id,
          slug: product.slug,
          vendorId: product.vendorId,
          categoryId: product.categoryId,
          status: product.status,
        })
        .from(product)
        .where(eq(product.id, id))
        .limit(1)
    )[0];
    if (!prod) throw new NotFoundException({ message: 'Anúncio não encontrado.' });
    if (!vendorIds.includes(prod.vendorId)) {
      throw new ForbiddenException({ message: 'Este anúncio não é seu.' });
    }

    const set: Record<string, unknown> = { updatedAt: new Date() };
    if (input.title !== undefined && input.title.trim().length >= 3) {
      set['titlePt'] = input.title.trim().slice(0, 140);
    }
    if (input.description !== undefined) set['descriptionPt'] = input.description.slice(0, 4000);
    if (input.categorySlug) {
      const cat = (
        await this.db
          .select({ id: category.id })
          .from(category)
          .where(eq(category.slug, input.categorySlug))
          .limit(1)
      )[0];
      if (cat) set['categoryId'] = cat.id;
    }
    const current = await this.db
      .select({ s3Key: productImage.s3Key })
      .from(productImage)
      .where(eq(productImage.productId, id));
    const movedTo = set['categoryId'] as string | undefined;
    const moved = movedTo !== undefined && movedTo !== prod.categoryId && prod.status === 'active';
    if (moved || input.photos) {
      // AUD-63: moving a listing to Vehicles or Real estate counts for the plan
      // like publishing it there, and so do photos added on an edit.
      await this.assertWithinPlan(
        prod.vendorId,
        moved ? movedTo : prod.categoryId,
        input.photos?.length ?? 0,
        // Not moved: the category it is already in is never refused.
        { productId: id, hadPhotos: current.length },
        !moved,
      );
    }
    await this.db.update(product).set(set).where(eq(product.id, id));

    if (
      (input.priceCents !== undefined && Number.isFinite(input.priceCents)) ||
      input.stock !== undefined
    ) {
      const newPrice =
        input.priceCents !== undefined && Number.isFinite(input.priceCents)
          ? Math.max(0, Math.trunc(input.priceCents))
          : undefined;

      // Capture the current price before we change it, to detect a drop.
      let oldPrice: number | undefined;
      if (newPrice !== undefined) {
        const row = (
          await this.db
            .select({ price: sql<number>`min(${productVariant.priceCents})::bigint` })
            .from(productVariant)
            .where(and(eq(productVariant.productId, id), eq(productVariant.isActive, true)))
        )[0];
        oldPrice = Number(row?.price ?? 0);
      }

      const vset: Record<string, unknown> = {};
      if (newPrice !== undefined) vset['priceCents'] = newPrice;
      if (input.stock !== undefined && Number.isFinite(input.stock)) {
        vset['stockQuantity'] = Math.max(0, Math.trunc(input.stock));
      }
      if (Object.keys(vset).length > 0) {
        await this.db.update(productVariant).set(vset).where(eq(productVariant.productId, id));
      }

      // Alert anyone who favourited this listing when the price drops.
      if (newPrice !== undefined && oldPrice !== undefined && newPrice < oldPrice) {
        await this.favorites.onPriceChange(id, newPrice);
      }
    }

    // Full photo replacement: existing URLs are kept as-is; new data URLs are
    // stored as media. An empty list falls back to a generated placeholder.
    const updateChecks: PhotoCheck[] = [];
    if (input.photos) {
      // Photos kept are the listing's own: an address from anywhere else would
      // show a picture nobody checked, and that can change later (AUD-63).
      const own = new Map(current.map((i) => [photoKey(i.s3Key), i.s3Key]));
      const keys: string[] = [];
      for (const p of input.photos) {
        if (!p.startsWith('data:')) {
          const kept = own.get(photoKey(p));
          if (kept) keys.push(kept);
          continue;
        }
        const check = await this.checkPhoto(p);
        if (check) updateChecks.push(check);
        if (check?.verdict === 'block') continue;
        try {
          keys.push(`/api/media/${await this.media.storeDataUrl(p)}`);
        } catch {
          // Skip an unparseable/oversized photo rather than failing the edit.
        }
      }
      const placeholder = keys.length === 0;
      if (placeholder) keys.push(`/ph?t=${encodeURIComponent(input.title ?? prod.slug)}`);
      // The old photos go only when the new ones are in.
      await this.db.transaction(async (tx) => {
        await tx.delete(productImage).where(eq(productImage.productId, id));
        await tx.insert(productImage).values(
          keys.map((s3Key, sortOrder) => ({
            id: randomUUID(),
            productId: id,
            s3Key,
            width: placeholder ? 640 : 1024,
            height: placeholder ? 480 : 768,
            altText: placeholder ? null : (input.title ?? '').slice(0, 140) || null,
            sortOrder,
          })),
        );
      });
    }

    // AI-09: an edit is read again (new words or photos can change the risk).
    if (this.moderation && (input.title || input.description || updateChecks.length)) {
      await this.moderation.reviewListing(id, updateChecks);
    }
    return { slug: prod.slug };
  }

  /** Remove (archive) one of the seller's own listings. */
  /** @internal use archiveListing(): it also refreshes the public lists. */
  async archiveListingImpl(id: string, sessionToken: string | null): Promise<{ ok: true }> {
    const vendorIds = await this.userVendorIds(sessionToken);
    const prod = (
      await this.db
        .select({ vendorId: product.vendorId, status: product.status })
        .from(product)
        .where(eq(product.id, id))
        .limit(1)
    )[0];
    if (!prod) throw new NotFoundException({ message: 'Anúncio não encontrado.' });
    if (!vendorIds.includes(prod.vendorId)) {
      throw new ForbiddenException({ message: 'Este anúncio não é seu.' });
    }
    // AUD-42: archived, it could be published again; removed means removed.
    if (prod.status === 'suspended') {
      throw new ForbiddenException({
        message: 'Este anúncio foi retirado pela equipa do Nhonga. Fale com o apoio.',
        code: 'suspended',
      });
    }
    await this.db
      .update(product)
      .set({ status: 'archived', updatedAt: new Date() })
      .where(eq(product.id, id));
    return { ok: true };
  }

  /** The signed-in seller's existing shop (name + slug), or null if they have
   *  none yet — the new-listing form uses it to decide whether to ask for a
   *  shop name (first-time seller onboarding). */
  async myShop(sessionToken: string | null): Promise<{ slug: string; displayName: string } | null> {
    if (!sessionToken) return null;
    let user: AuthUser;
    try {
      user = await this.auth.me(sessionToken);
    } catch {
      return null;
    }
    const link = (
      await this.db
        .select({ vendorId: vendorUser.vendorId })
        .from(vendorUser)
        .where(eq(vendorUser.userId, user.id))
        .limit(1)
    )[0];
    if (!link) return null;
    const v = (
      await this.db
        .select({ slug: vendor.slug, displayName: vendor.displayName })
        .from(vendor)
        .where(eq(vendor.id, link.vendorId))
        .limit(1)
    )[0];
    return v ?? null;
  }

  /** The signed-in seller's own shop, created on their first listing. The
   *  chosen shop name is used only when the shop is first created. */
  private async ensureUserVendor(
    user: AuthUser,
    shopName?: string,
    districtId?: string | null,
  ): Promise<string> {
    const linked = async (db: Db): Promise<string | undefined> =>
      (
        await db
          .select({ vendorId: vendorUser.vendorId })
          .from(vendorUser)
          .where(eq(vendorUser.userId, user.id))
          .limit(1)
      )[0]?.vendorId;
    const has = await linked(this.db);
    if (has) return has;

    // A new shop starts where its first ad is. Without a chosen place it has
    // none, rather than an arbitrary district.
    const dist = districtId ? { id: districtId } : undefined;
    const name =
      shopName?.trim().slice(0, 80) ||
      user.displayName.trim() ||
      `Loja ${(user.phoneE164 ?? '').slice(-4)}`;
    const phone = (user.phoneE164 ?? '').replace(/^\+/, '');
    // Two taps on the first listing must not open two shops (AUD-66).
    const { vendorId, opened } = await this.db.transaction(async (t) => {
      const tx = t as unknown as Db;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`shop:${user.id}`}))`);
      const already = await linked(tx);
      if (already) return { vendorId: already, opened: false };
      const id = randomUUID();
      // status 'pending_kyc' → no "Verificado" selo until they pass KYC or go Pro.
      await tx.insert(vendor).values({
        id,
        slug: await this.uniqueVendorSlug(name, tx),
        legalName: name,
        displayName: name,
        vendorType: 'individual',
        ...(dist ? { districtId: dist.id } : {}),
        status: 'pending_kyc',
        whatsapp: phone,
        contactPhone: phone,
      });
      await tx
        .insert(vendorUser)
        .values({ id: randomUUID(), vendorId: id, userId: user.id, role: 'owner' });
      return { vendorId: id, opened: true };
    });
    if (!opened) return vendorId;
    // GROW-08: rewards for friends this person invited, waiting for a shop.
    await grantEarned(this.db, user.id, vendorId).catch(() => {});
    return vendorId;
  }

  private async uniqueVendorSlug(name: string, db: Db = this.db): Promise<string> {
    const base =
      name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
        .slice(0, 50) || 'loja';
    for (let n = 0; n < 50; n++) {
      const candidate = n === 0 ? base : `${base}-${n + 1}`;
      const hit = (
        await db.select({ id: vendor.id }).from(vendor).where(eq(vendor.slug, candidate)).limit(1)
      )[0];
      if (!hit) return candidate;
    }
    return `${base}-${randomUUID().slice(0, 6)}`;
  }

  /** The shared demo shop that owns visitor-created listings. */
  private async ensureCommunityVendor(): Promise<string> {
    const existing = (
      await this.db
        .select({ id: vendor.id })
        .from(vendor)
        .where(eq(vendor.slug, 'anuncios-demo'))
        .limit(1)
    )[0];
    if (existing) return existing.id;

    const dist = (await this.db.select({ id: district.id }).from(district).limit(1))[0];
    const id = randomUUID();
    await this.db.insert(vendor).values({
      id,
      slug: 'anuncios-demo',
      legalName: 'Anúncios da Comunidade',
      displayName: 'Anúncios da Comunidade',
      vendorType: 'individual',
      ...(dist ? { districtId: dist.id } : {}),
      status: 'active',
      whatsapp: '258840000000',
      contactPhone: '258840000000',
    });
    return id;
  }

  /** A URL-safe, unique slug derived from the title. */
  private async uniqueSlug(title: string): Promise<string> {
    const base =
      title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
        .slice(0, 60) || 'anuncio';
    for (let n = 0; n < 50; n++) {
      const candidate = n === 0 ? base : `${base}-${n + 1}`;
      const hit = (
        await this.db
          .select({ id: product.id })
          .from(product)
          .where(eq(product.slug, candidate))
          .limit(1)
      )[0];
      if (!hit) return candidate;
    }
    return `${base}-${randomUUID().slice(0, 6)}`;
  }

  /** Browse published products. Kept intentionally simple for the read slice:
   *  no OpenSearch, no facets - a straight Postgres query behind the contract's
   *  {items, page} envelope. */
  /**
   * Browse published products with filtering and sorting behind the contract's
   * {items, page, total} envelope. Category, vendor and free-text filters run
   * in SQL; price, stock and sort are applied to the mapped list items because
   * the headline price is derived from the cheapest in-stock variant. At real
   * scale this moves to OpenSearch (D-09); the behaviour and shape are the same.
   */
  // Listing writes go through these, so public lists never show stale data
  // from this process after a seller changes something (PRE-05).
  createListing(...a: Parameters<CatalogService['createListingImpl']>) {
    return this.createListingImpl(...a).finally(() => this.invalidateBrowse());
  }
  setListingStatus(...a: Parameters<CatalogService['setListingStatusImpl']>) {
    return this.setListingStatusImpl(...a).finally(() => this.invalidateBrowse());
  }
  updateListing(...a: Parameters<CatalogService['updateListingImpl']>) {
    return this.updateListingImpl(...a).finally(() => this.invalidateBrowse());
  }
  archiveListing(...a: Parameters<CatalogService['archiveListingImpl']>) {
    return this.archiveListingImpl(...a).finally(() => this.invalidateBrowse());
  }

  /** listProducts for public pages, answered from the short cache (PRE-05). */
  listProductsCached(lang: Lang, filters: ProductFilters = {}): Promise<ProductListResponse> {
    return this.browse.get(`list:${lang}:${JSON.stringify(filters)}`, () =>
      this.listProducts(lang, filters),
    ) as Promise<ProductListResponse>;
  }

  /** suggest for the search box, answered from the short cache (PRE-05). */
  suggestCached(q: string, lang: Lang): Promise<{ slug: string; title: string }[]> {
    return this.browse.get(`suggest:${lang}:${q.trim().toLowerCase().slice(0, 60)}`, () =>
      this.suggest(q, lang),
    ) as Promise<{ slug: string; title: string }[]>;
  }

  /** Home page counters, answered from the short cache (PRE-05). */
  homeStatsCached(): ReturnType<CatalogService['homeStats']> {
    return this.browse.get('stats', () => this.homeStats()) as ReturnType<
      CatalogService['homeStats']
    >;
  }

  /** Called after any listing write, so public lists show it at once: on this
   *  task, and on every other one (through Redis, or through Postgres). */
  invalidateBrowse(): void {
    this.browse.clear();
    this.bus?.announce();
  }

  async listProducts(lang: Lang, filters: ProductFilters = {}): Promise<ProductListResponse> {
    const tokens = tokenize(filters.q ?? '');
    const first = await this.runListQuery(lang, filters, tokens);
    if (first.total > 0 || tokens.length === 0) return first;

    // Nothing matched as typed: try again with spelling corrections drawn from
    // words that actually appear in listings ("toyta" → "toyota").
    const corrected = correctTokens(tokens, await this.searchVocabulary());
    if (!corrected) return first;
    const second = await this.runListQuery(lang, filters, corrected);
    return second.total > 0 ? { ...second, correctedQuery: corrected.join(' ') } : first;
  }

  /** Words used across active listings, categories and places (typo vocabulary). */
  private async searchVocabulary(): Promise<Map<string, number>> {
    const now = Date.now();
    if (this.vocabCache && now - this.vocabCache.at < 5 * 60_000) return this.vocabCache.vocab;
    const [titles, cats, places, provs] = await Promise.all([
      this.db
        .select({ pt: product.titlePt, en: product.titleEn, attrs: product.attributes })
        .from(product)
        .where(eq(product.status, 'active')),
      this.db.select({ pt: category.namePt, en: category.nameEn }).from(category),
      this.db.select({ n: district.name }).from(district),
      this.db.select({ n: province.name }).from(province),
    ]);
    const texts: string[] = [];
    for (const t of titles) {
      texts.push(t.pt, t.en ?? '');
      for (const v of Object.values((t.attrs ?? {}) as Record<string, unknown>)) {
        if (typeof v === 'string') texts.push(v);
      }
    }
    for (const c of cats) texts.push(c.pt, c.en ?? '');
    for (const p of places) texts.push(p.n);
    for (const p of provs) texts.push(p.n);
    const vocab = buildVocabulary(texts);
    this.vocabCache = { at: now, vocab };
    return vocab;
  }

  private vocabCache: { at: number; vocab: Map<string, number> } | null = null;

  /**
   * Browsing without words (home, category, shop, location, price, filters):
   * filtering, ordering and the page cut all happen in Postgres, so the API
   * reads one page of listings, not the whole catalogue (P1-01).
   * The order matches the in-memory path: Destaque first, then listings with a
   * banner, then the chosen sort.
   */
  private async runBrowseQuery(
    lang: Lang,
    filters: ProductFilters,
    limit: number,
  ): Promise<ProductListResponse> {
    const offset = decodeCursor(filters.cursor);
    const conds: SQL[] = [eq(product.status, 'active')];
    if (filters.ids) conds.push(inArray(product.id, [...filters.ids]));
    if (filters.categorySlug) conds.push(eq(category.slug, filters.categorySlug));
    if (filters.vendorSlug) conds.push(eq(vendor.slug, filters.vendorSlug));
    if (filters.province) conds.push(eq(district.provinceCode, filters.province));
    if (filters.district)
      conds.push(
        sql`coalesce(${product.districtId}, ${vendor.districtId}) = ${asUuidOrNil(filters.district)}`,
      );
    if (filters.inStockOnly) conds.push(sql`${IN_STOCK}`);
    if (filters.minPriceCents !== undefined) {
      conds.push(sql`${HEAD_PRICE} >= ${filters.minPriceCents}`);
    }
    if (filters.maxPriceCents !== undefined) {
      conds.push(sql`${HEAD_PRICE} <= ${filters.maxPriceCents}`);
    }
    for (const [key, cond] of Object.entries(filters.attributes ?? {})) {
      const v = sql`(${product.attributes} ->> ${key})`;
      if (typeof cond === 'string') {
        conds.push(sql`${v} = ${cond}`);
        continue;
      }
      conds.push(sql`${v} ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$'`);
      if (cond.min !== undefined) conds.push(sql`${v}::numeric >= ${cond.min}`);
      if (cond.max !== undefined) conds.push(sql`${v}::numeric <= ${cond.max}`);
    }

    const recent = sql`greatest(${product.publishedAt}, ${product.bumpedAt})`;
    const sortKey = filters.sort ?? 'relevance';
    const chosen: SQL[] =
      sortKey === 'price_asc'
        ? [sql`${HEAD_PRICE} asc`]
        : sortKey === 'price_desc'
          ? [sql`${HEAD_PRICE} desc`]
          : sortKey === 'rating'
            ? [sql`coalesce(${product.ratingAvg}, 0) desc`]
            : [];
    const order: SQL[] = [
      sql`(${product.featuredUntil} is not null and ${product.featuredUntil} > now()) desc`,
      sql`(${product.bannerId} is not null) desc`,
      ...chosen,
      sql`${recent} desc nulls last`,
      sql`${product.id}`,
    ];

    const rows = await this.db
      .select({
        id: product.id,
        slug: product.slug,
        titlePt: product.titlePt,
        titleEn: product.titleEn,
        ratingAvg: product.ratingAvg,
        ratingCount: product.ratingCount,
        attributes: product.attributes,
        publishedAt: product.publishedAt,
        featuredUntil: product.featuredUntil,
        viewCount: product.viewCount,
        bannerId: product.bannerId,
        catSlug: category.slug,
        catPt: category.namePt,
        catEn: category.nameEn,
        vId: vendor.id,
        vSlug: vendor.slug,
        vName: vendor.displayName,
        vStatus: vendor.status,
        vProUntil: vendor.proUntil,
        vLocation: district.name,
        vRatingAvg: vendor.ratingAvg,
        vRatingCount: vendor.ratingCount,
        total: sql<number>`count(*) over ()`,
      })
      .from(product)
      .innerJoin(vendor, eq(product.vendorId, vendor.id))
      .innerJoin(category, eq(product.categoryId, category.id))
      .leftJoin(
        district,
        sql`${district.id} = coalesce(${product.districtId}, ${vendor.districtId})`,
      )
      .where(and(...conds))
      .orderBy(...order)
      .limit(limit)
      .offset(offset);

    const ids = rows.map((p) => p.id);
    const [variantsByProduct, imagesByProduct] = await Promise.all([
      this.variantsFor(ids),
      this.primaryImageFor(ids),
    ]);
    const items = rows.map((p) =>
      toListItem(
        {
          id: p.id,
          slug: p.slug,
          titlePt: p.titlePt,
          titleEn: p.titleEn,
          ratingAvg: p.ratingAvg,
          ratingCount: p.ratingCount,
          postedAt: p.publishedAt,
          featuredUntil: p.featuredUntil,
          attributes: p.attributes,
          viewCount: p.viewCount,
          categorySlug: p.catSlug,
          categoryNamePt: p.catPt,
          categoryNameEn: p.catEn,
          vendor: {
            id: p.vId,
            slug: p.vSlug,
            displayName: p.vName,
            status: p.vStatus,
            proUntil: p.vProUntil,
            ratingAvg: p.vRatingAvg,
            ratingCount: p.vRatingCount,
            location: p.vLocation,
          },
          variants: variantsByProduct.get(p.id) ?? [],
          primaryImage: imagesByProduct.get(p.id) ?? null,
          bannerId: p.bannerId,
        },
        lang,
      ),
    );
    const total = Number(rows[0]?.total ?? 0);
    const hasMore = total > offset + rows.length;
    return {
      total,
      items,
      page: { cursor: hasMore ? encodeCursor(offset + rows.length) : null, hasMore },
    };
  }

  private async runListQuery(
    lang: Lang,
    filters: ProductFilters,
    tokens: readonly string[],
  ): Promise<ProductListResponse> {
    // A list of favourites comes whole; anything else is a page of at most 48.
    const limit = filters.ids ? MAX_LIST_IDS : Math.min(Math.max(filters.limit ?? 24, 1), 48);
    const hasQuery = tokens.length > 0;
    if (!hasQuery) return this.runBrowseQuery(lang, filters, limit);

    // The category filter is applied after the query when there is free text,
    // so the per-category counts can be computed from the same result set.
    const conds: SQL[] = [eq(product.status, 'active')];
    if (filters.categorySlug && !hasQuery) conds.push(eq(category.slug, filters.categorySlug));
    if (filters.vendorSlug) conds.push(eq(vendor.slug, filters.vendorSlug));
    if (filters.province) conds.push(eq(district.provinceCode, filters.province));
    if (filters.district)
      conds.push(
        sql`coalesce(${product.districtId}, ${vendor.districtId}) = ${asUuidOrNil(filters.district)}`,
      );
    // Every token must match (AND); each token may match any field, in any
    // inflection or synonym (OR), at the start of a word, accent-insensitively.
    for (const token of tokens) {
      const alts = expandToken(token);
      const m = or(...alts.map((a) => sql`${product.searchDoc} ~ ${termRegex(a)}`));
      if (m) conds.push(m);
    }

    const rows = await this.db
      .select({
        id: product.id,
        slug: product.slug,
        titlePt: product.titlePt,
        titleEn: product.titleEn,
        ratingAvg: product.ratingAvg,
        ratingCount: product.ratingCount,
        attributes: product.attributes,
        publishedAt: product.publishedAt,
        featuredUntil: product.featuredUntil,
        bumpedAt: product.bumpedAt,
        viewCount: product.viewCount,
        bannerId: product.bannerId,
        catSlug: category.slug,
        catPt: category.namePt,
        catEn: category.nameEn,
        vId: vendor.id,
        vSlug: vendor.slug,
        vName: vendor.displayName,
        vStatus: vendor.status,
        vProUntil: vendor.proUntil,
        vLocation: district.name,
        vRatingAvg: vendor.ratingAvg,
        vRatingCount: vendor.ratingCount,
        descPt: product.descriptionPt,
        descEn: product.descriptionEn,
        provName: province.name,
      })
      .from(product)
      .innerJoin(vendor, eq(product.vendorId, vendor.id))
      .innerJoin(category, eq(product.categoryId, category.id))
      .leftJoin(
        district,
        sql`${district.id} = coalesce(${product.districtId}, ${vendor.districtId})`,
      )
      .leftJoin(province, eq(district.provinceCode, province.code))
      .where(and(...conds))
      // Bounded: a text query is scored in memory, so it looks at the most
      // recent matches only (a query that matches more is too broad to rank).
      .orderBy(desc(sql`greatest(${product.publishedAt}, ${product.bumpedAt})`))
      .limit(MAX_TEXT_CANDIDATES);

    // Relevance score per listing (only meaningful with a text query).
    const scores = new Map<string, number>();
    if (hasQuery) {
      for (const p of rows) {
        scores.set(
          p.id,
          scoreListing(tokens, {
            title: normalise(`${p.titlePt} ${p.titleEn ?? ''}`),
            category: normalise(`${p.catSlug} ${p.catPt} ${p.catEn ?? ''}`),
            attributes: normalise(Object.values(p.attributes ?? {}).join(' ')),
            location: normalise(`${p.vLocation ?? ''} ${p.provName ?? ''}`),
            vendor: normalise(p.vName),
            description: normalise(`${p.descPt ?? ''} ${p.descEn ?? ''}`),
          }),
        );
      }
    }

    // Per-category counts for the query (before the category filter narrows it).
    let categoryCounts: ProductListResponse['categoryCounts'];
    if (hasQuery) {
      const byCat = new Map<string, { slug: string; name: string; count: number }>();
      for (const p of rows) {
        const cur = byCat.get(p.catSlug) ?? {
          slug: p.catSlug,
          name: pickText(p.catPt, p.catEn, lang),
          count: 0,
        };
        cur.count += 1;
        byCat.set(p.catSlug, cur);
      }
      categoryCounts = [...byCat.values()].sort((a, b) => b.count - a.count);
    }
    const scopedRows =
      hasQuery && filters.categorySlug
        ? rows.filter((p) => p.catSlug === filters.categorySlug)
        : rows;

    const ids = scopedRows.map((p) => p.id);
    const variantsByProduct = await this.variantsFor(ids);
    const imagesByProduct = await this.primaryImageFor(ids);

    // Preserve publishedAt alongside the mapped item for the "newest" sort.
    let mapped = scopedRows.map((p) => ({
      item: toListItem(
        {
          id: p.id,
          slug: p.slug,
          titlePt: p.titlePt,
          titleEn: p.titleEn,
          ratingAvg: p.ratingAvg,
          ratingCount: p.ratingCount,
          postedAt: p.publishedAt,
          featuredUntil: p.featuredUntil,
          attributes: p.attributes,
          viewCount: p.viewCount,
          categorySlug: p.catSlug,
          categoryNamePt: p.catPt,
          categoryNameEn: p.catEn,
          vendor: {
            id: p.vId,
            slug: p.vSlug,
            displayName: p.vName,
            status: p.vStatus,
            proUntil: p.vProUntil,
            ratingAvg: p.vRatingAvg,
            ratingCount: p.vRatingCount,
            location: p.vLocation,
          },
          variants: variantsByProduct.get(p.id) ?? [],
          primaryImage: imagesByProduct.get(p.id) ?? null,
          bannerId: p.bannerId,
        },
        lang,
      ),
      // A bump surfaces the listing in "newest"/"relevance" as if just posted.
      publishedAt: recency(p.publishedAt, p.bumpedAt),
      attributes: p.attributes,
      score: scores.get(p.id) ?? 0,
    }));

    if (filters.inStockOnly) mapped = mapped.filter((m) => m.item.inStock);
    if (filters.minPriceCents !== undefined)
      mapped = mapped.filter((m) => m.item.priceCents >= filters.minPriceCents!);
    if (filters.maxPriceCents !== undefined)
      mapped = mapped.filter((m) => m.item.priceCents <= filters.maxPriceCents!);

    // Per-category attribute filters: exact match for text/enum, min/max for
    // numbers. Values live in the product.attributes jsonb as strings.
    if (filters.attributes) {
      for (const [key, cond] of Object.entries(filters.attributes)) {
        mapped = mapped.filter((m) => {
          const raw = (m.attributes ?? {})[key];
          if (raw === undefined) return false;
          if (typeof cond === 'string') return raw === cond;
          const n = Number(raw);
          if (!Number.isFinite(n)) return false;
          if (cond.min !== undefined && n < cond.min) return false;
          if (cond.max !== undefined && n > cond.max) return false;
          return true;
        });
      }
    }

    mapped.sort(sorter(filters.sort ?? 'relevance'));
    // A designed banner earns a gentle lift (stable tiebreaker): among listings
    // of equal rank, the ones with a banner surface first. Applied before the
    // featured sort, so it never outranks a paid Destaque.
    mapped.sort((a, b) => Number(b.item.bannerUrl != null) - Number(a.item.bannerUrl != null));
    // Featured (Destaque) listings rank above the rest, preserving the order
    // within each group (stable sort). Price sorts keep featured-first too.
    mapped.sort((a, b) => Number(b.item.featured) - Number(a.item.featured));

    const total = mapped.length;
    const offset = decodeCursor(filters.cursor);
    const page = mapped.slice(offset, offset + limit).map((m) => m.item);
    const hasMore = total > offset + page.length;
    return {
      total,
      items: page,
      page: { cursor: hasMore ? encodeCursor(offset + page.length) : null, hasMore },
      ...(categoryCounts ? { categoryCounts } : {}),
    };
  }

  /** All provinces (for the location search picker), ordered by name. */
  async provinces(): Promise<ReadonlyArray<{ code: string; name: string }>> {
    return this.db
      .select({ code: province.code, name: province.name })
      .from(province)
      .orderBy(asc(province.name));
  }

  /** All districts (for the province → district location drill-down). */
  async districts(): Promise<ReadonlyArray<{ id: string; name: string; province: string }>> {
    return this.db
      .select({ id: district.id, name: district.name, province: district.provinceCode })
      .from(district)
      .orderBy(asc(district.provinceCode), asc(district.name));
  }

  /** Live marketplace totals for the home social-proof strip (real counts). */
  async homeStats(): Promise<{
    listings: number;
    vendors: number;
    verifiedVendors: number;
  }> {
    const [listings] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(product)
      .where(eq(product.status, 'active'));
    // A vendor "counts" once it has at least one active listing; verified =
    // status 'active' (the selo shown across the app).
    const [vendors] = await this.db
      .select({ n: sql<number>`count(distinct ${product.vendorId})::int` })
      .from(product)
      .where(eq(product.status, 'active'));
    const [verified] = await this.db
      .select({ n: sql<number>`count(distinct ${product.vendorId})::int` })
      .from(product)
      .innerJoin(vendor, eq(vendor.id, product.vendorId))
      .where(and(eq(product.status, 'active'), eq(vendor.status, 'active')));
    return {
      listings: listings?.n ?? 0,
      vendors: vendors?.n ?? 0,
      verifiedVendors: verified?.n ?? 0,
    };
  }

  /** Lightweight title suggestions for the search autocomplete. */
  async suggest(q: string, lang: Lang): Promise<{ slug: string; title: string }[]> {
    if (q.trim().length < 2) return [];
    const tokens = tokenize(q);
    if (tokens.length === 0) return [];
    // Accent-insensitive, word-start matching on titles; every word must appear.
    const titleHay = sql`regexp_replace(translate(lower(concat_ws(' ', ${product.titlePt}, ${product.titleEn})), ${SQL_ACCENTS_FROM}, ${SQL_ACCENTS_TO}), '[^a-z0-9]+', ' ', 'g')`;
    const conds: SQL[] = [eq(product.status, 'active')];
    for (const token of tokens) {
      // Prefix match (not whole-word): suggestions run while the user is still typing.
      const alts = inflections(token);
      // search_doc contains the title, so a word starting in the title also
      // starts in search_doc: this first test uses the trigram index and
      // leaves the exact title test only a few rows to check (PRE-05).
      const pre = or(...alts.map((a) => sql`${product.searchDoc} ~ ${`\\m${a}`}`));
      if (pre) conds.push(pre);
      const m = or(...alts.map((a) => sql`${titleHay} ~ ${`\\m${a}`}`));
      if (m) conds.push(m);
    }
    const rows = await this.db
      .select({ slug: product.slug, titlePt: product.titlePt, titleEn: product.titleEn })
      .from(product)
      .where(and(...conds))
      .orderBy(desc(product.bumpedAt), desc(product.publishedAt))
      .limit(6);
    return rows.map((r) => ({ slug: r.slug, title: pickText(r.titlePt, r.titleEn, lang) }));
  }

  /**
   * Every active listing for the site map (SEO-01). Not the paged list: its
   * cursor stops at 2 000 results. One site map file holds 50 000 addresses.
   */
  async sitemapEntries(): Promise<{ slug: string; shop: string; updatedAt: string }[]> {
    const rows = await this.db
      .select({ slug: product.slug, shop: vendor.slug, updatedAt: product.updatedAt })
      .from(product)
      .innerJoin(vendor, eq(product.vendorId, vendor.id))
      .where(eq(product.status, 'active'))
      .orderBy(desc(product.publishedAt))
      .limit(40_000);
    return rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() }));
  }

  /** Full detail by UUID or slug. */
  async getProduct(idOrSlug: string, lang: Lang): Promise<ProductDetail> {
    const rows = await this.db
      .select({
        id: product.id,
        slug: product.slug,
        titlePt: product.titlePt,
        titleEn: product.titleEn,
        descPt: product.descriptionPt,
        descEn: product.descriptionEn,
        attributes: product.attributes,
        ratingAvg: product.ratingAvg,
        ratingCount: product.ratingCount,
        publishedAt: product.publishedAt,
        viewCount: product.viewCount,
        contactCount: product.contactCount,
        shareCount: product.shareCount,
        featuredUntil: product.featuredUntil,
        bannerId: product.bannerId,
        imeiOnFile: sql<boolean>`${product.imei} is not null`,
        cSlug: category.slug,
        cNamePt: category.namePt,
        cNameEn: category.nameEn,
        vId: vendor.id,
        vSlug: vendor.slug,
        vName: vendor.displayName,
        vStatus: vendor.status,
        vProUntil: vendor.proUntil,
        vLocation: district.name,
        vRatingAvg: vendor.ratingAvg,
        vRatingCount: vendor.ratingCount,
        vCreatedAt: vendor.createdAt,
        vWhatsapp: vendor.whatsapp,
        vContactPhone: vendor.contactPhone,
        vShowWhatsapp: vendor.showWhatsapp,
        vShowPhone: vendor.showPhone,
      })
      .from(product)
      .innerJoin(category, eq(product.categoryId, category.id))
      .innerJoin(vendor, eq(product.vendorId, vendor.id))
      .leftJoin(
        district,
        sql`${district.id} = coalesce(${product.districtId}, ${vendor.districtId})`,
      )
      .where(
        and(
          eq(product.status, 'active'),
          or(eq(product.slug, idOrSlug), eq(product.id, asUuidOrNil(idOrSlug))),
        ),
      )
      .limit(1);

    const p = rows[0];
    if (p === undefined)
      throw new NotFoundException({ error: 'Not Found', message: 'Anúncio não encontrado.' });

    const variants = (await this.variantsFor([p.id])).get(p.id) ?? [];
    const images = await this.allImagesFor(p.id);

    const base = toListItem(
      {
        id: p.id,
        slug: p.slug,
        titlePt: p.titlePt,
        titleEn: p.titleEn,
        ratingAvg: p.ratingAvg,
        ratingCount: p.ratingCount,
        postedAt: p.publishedAt,
        featuredUntil: p.featuredUntil,
        attributes: p.attributes,
        viewCount: p.viewCount,
        categorySlug: p.cSlug,
        categoryNamePt: p.cNamePt,
        categoryNameEn: p.cNameEn,
        vendor: {
          id: p.vId,
          slug: p.vSlug,
          displayName: p.vName,
          status: p.vStatus,
          proUntil: p.vProUntil,
          ratingAvg: p.vRatingAvg,
          ratingCount: p.vRatingCount,
          location: p.vLocation,
        },
        variants,
        primaryImage: images[0] ?? null,
        bannerId: p.bannerId,
      },
      lang,
    );

    const active = variants.filter((v) => v.isActive);
    void headlineVariant(active); // headline price already set on base

    return {
      ...base,
      vendor: {
        ...base.vendor,
        whatsapp: null,
        phone: null,
        memberSince: p.vCreatedAt.toISOString(),
        contact: contactAvailability({
          whatsapp: p.vWhatsapp,
          contactPhone: p.vContactPhone,
          showWhatsapp: p.vShowWhatsapp,
          showPhone: p.vShowPhone,
        }),
      },
      category: { slug: p.cSlug, name: pickText(p.cNamePt, p.cNameEn, lang) },
      description: pickText(p.descPt ?? '', p.descEn, lang),
      attributes: p.attributes,
      imeiOnFile: p.imeiOnFile,
      images: images.map(toImageDto),
      variants: active.map(toVariantDto),
      options: buildOptions(active),
      stats: { views: p.viewCount, contacts: p.contactCount, shares: p.shareCount },
    };
  }

  /** The filterable attributes defined for a category (for the filter UI). */
  async categoryAttributes(
    slug: string,
    lang: Lang,
    form = false,
  ): Promise<CategoryAttributeDto[]> {
    const rows = await this.db
      .select({
        key: categoryAttribute.key,
        labelPt: categoryAttribute.labelPt,
        labelEn: categoryAttribute.labelEn,
        dataType: categoryAttribute.dataType,
        options: categoryAttribute.options,
      })
      .from(categoryAttribute)
      .innerJoin(category, eq(categoryAttribute.categoryId, category.id))
      .where(
        and(
          eq(category.slug, slug),
          // The posting form also asks for what is not a filter (the IMEI).
          ...(form ? [] : [eq(categoryAttribute.isFilterable, true)]),
        ),
      )
      .orderBy(asc(categoryAttribute.sortOrder));
    return rows.map((r) => ({
      key: r.key,
      label: lang === 'en' ? r.labelEn : r.labelPt,
      dataType: r.dataType as CategoryAttributeDto['dataType'],
      options: r.options ?? null,
    }));
  }

  /** Record an engagement event on a listing, bumping the matching counter.
   *  Fire-and-forget from the client; best-effort. */
  /** File a trust-&-safety report against a listing (anonymous). */
  async createReport(
    idOrSlug: string,
    input: { reason: string; note?: string },
  ): Promise<{ id: string }> {
    if (!(REPORT_REASONS as readonly string[]).includes(input.reason)) {
      throw new BadRequestException({ message: 'Motivo de denúncia inválido.' });
    }
    const rows = await this.db
      .select({ id: product.id, slug: product.slug })
      .from(product)
      .where(or(eq(product.slug, idOrSlug), eq(product.id, asUuidOrNil(idOrSlug))))
      .limit(1);
    const p = rows[0];
    if (p === undefined) throw new NotFoundException({ message: 'Anúncio não encontrado.' });
    const note =
      typeof input.note === 'string' && input.note.trim() !== ''
        ? input.note.trim().slice(0, 1000)
        : null;
    const id = randomUUID();
    await this.db
      .insert(listingReport)
      .values({ id, productId: p.id, productSlug: p.slug, reason: input.reason, note });
    return { id };
  }

  async recordEvent(idOrSlug: string, event: 'contact' | 'share' | 'view'): Promise<void> {
    const where = or(eq(product.slug, idOrSlug), eq(product.id, asUuidOrNil(idOrSlug)));
    const set =
      event === 'contact'
        ? { contactCount: sql`${product.contactCount} + 1` }
        : event === 'share'
          ? { shareCount: sql`${product.shareCount} + 1` }
          : { viewCount: sql`${product.viewCount} + 1` };
    await this.db.update(product).set(set).where(where);

    // A contact is worth telling the seller about.
    if (event === 'contact') {
      const p = (
        await this.db
          .select({ vendorId: product.vendorId, slug: product.slug, title: product.titlePt })
          .from(product)
          .where(where)
          .limit(1)
      )[0];
      if (p) {
        await this.notifications.notifyVendorOwners(p.vendorId, {
          type: 'contact',
          title: 'Novo contacto',
          body: p.title,
          href: `/produto/${p.slug}`,
        });
      }
    }
  }

  private async variantsFor(productIds: string[]): Promise<Map<string, VariantRow[]>> {
    const map = new Map<string, VariantRow[]>();
    if (productIds.length === 0) return map;
    const rows = await this.db
      .select({
        productId: productVariant.productId,
        id: productVariant.id,
        sku: productVariant.sku,
        options: productVariant.options,
        priceCents: productVariant.priceCents,
        compareAtCents: productVariant.compareAtCents,
        stockQuantity: productVariant.stockQuantity,
        isActive: productVariant.isActive,
      })
      .from(productVariant)
      .where(inArray(productVariant.productId, productIds));
    for (const r of rows) {
      const { productId, ...v } = r;
      if (!map.has(productId)) map.set(productId, []);
      map.get(productId)!.push(v);
    }
    return map;
  }

  private async primaryImageFor(productIds: string[]): Promise<Map<string, ImageRow>> {
    const map = new Map<string, ImageRow>();
    if (productIds.length === 0) return map;
    const rows = await this.db
      .select({
        productId: productImage.productId,
        url: productImage.s3Key,
        width: productImage.width,
        height: productImage.height,
        lqip: productImage.lqip,
        altText: productImage.altText,
      })
      .from(productImage)
      .where(inArray(productImage.productId, productIds))
      .orderBy(asc(productImage.sortOrder));
    for (const r of rows) {
      if (!map.has(r.productId)) {
        const { productId, ...img } = r;
        map.set(productId, img);
      }
    }
    return map;
  }

  private async allImagesFor(productId: string): Promise<ImageRow[]> {
    const rows = await this.db
      .select({
        url: productImage.s3Key,
        width: productImage.width,
        height: productImage.height,
        lqip: productImage.lqip,
        altText: productImage.altText,
      })
      .from(productImage)
      .where(eq(productImage.productId, productId))
      .orderBy(asc(productImage.sortOrder));
    return rows;
  }
}

type Sortable = { item: ProductListItem; publishedAt: Date | null; score: number };

/** The more recent of publishedAt and bumpedAt — a bump counts as fresh. */
function recency(publishedAt: Date | null, bumpedAt: Date | null): Date | null {
  if (!bumpedAt) return publishedAt;
  if (!publishedAt) return bumpedAt;
  return bumpedAt.getTime() > publishedAt.getTime() ? bumpedAt : publishedAt;
}

/**
 * Comparator per sort key. Relevance ranks by text-match score (0 for every
 * listing when there is no query) and then by recency, so fresh listings lead.
 */
function sorter(key: SortKey): (a: Sortable, b: Sortable) => number {
  switch (key) {
    case 'price_asc':
      return (a, b) => a.item.priceCents - b.item.priceCents;
    case 'price_desc':
      return (a, b) => b.item.priceCents - a.item.priceCents;
    case 'rating':
      return (a, b) => (b.item.ratingAvg ?? 0) - (a.item.ratingAvg ?? 0);
    case 'newest':
      return (a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0);
    default:
      return (a, b) =>
        b.score - a.score || (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0);
  }
}

/** Upper bound on rows a text query scores in memory. */
const MAX_TEXT_CANDIDATES = 1000;

/** The price and stock a listing shows (headlineVariant), denormalised on the
 *  listing by the variant trigger of migration 0022. */
const HEAD_PRICE = sql`${product.displayPriceCents}`;
const IN_STOCK = sql`${product.inStock}`;

// Search words are matched against product.search_doc: the same normalised
// text (titles, description, category, attributes, shop, place), built by the
// triggers of migration 0022 with the rules of normalise() in search-text.ts.

/** Products may be addressed by slug or UUID. When the value is not a UUID, this
 *  returns a sentinel that cannot match any id, so the slug branch decides. */
function asUuidOrNil(value: string): string {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return UUID.test(value) ? value : '00000000-0000-0000-0000-000000000000';
}

/** Daily listing ceiling per shop (LISTINGS_PER_DAY, default 10). It stops
 *  flooding without getting in the way of a real seller. */
export function listingsPerDay(raw: string | undefined = process.env['LISTINGS_PER_DAY']): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 10;
}

/**
 * Page cursors (P2-11). Opaque to clients ("c1." + base64url of the offset), so
 * the API can move to keyset pagination later without breaking anyone. A bad
 * cursor means the first page; deep pages are capped at 2 000 results.
 */
const MAX_OFFSET = 2000;
export function encodeCursor(offset: number): string {
  return `c1.${Buffer.from(String(offset)).toString('base64url')}`;
}
export function decodeCursor(cursor: string | undefined): number {
  if (!cursor?.startsWith('c1.')) return 0;
  const n = Number(Buffer.from(cursor.slice(3), 'base64url').toString());
  return Number.isInteger(n) && n >= 0 ? Math.min(n, MAX_OFFSET) : 0;
}

/** Listing attributes as sent by the posting form: short text only, a bounded
 *  number of keys, nothing empty. Keys are labels shown to buyers. */
export function cleanAttributes(input: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(input ?? {})) {
    if (Object.keys(out).length >= 24) break;
    if (typeof k !== 'string' || typeof v !== 'string') continue;
    const key = k.trim().slice(0, 40);
    const val = v.trim().slice(0, 120);
    if (key && val) out[key] = val;
  }
  return out;
}

/** The same photo written as a path or as a full address: its media id. */
function photoKey(url: string): string {
  return /\/api\/media\/([0-9a-f-]{36})/i.exec(url)?.[1]?.toLowerCase() ?? url;
}
