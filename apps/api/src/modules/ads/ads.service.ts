import { randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, gte, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db } from '../../db/types.js';
import type { AppConfig } from '../../config/config.schema.js';
import { adCampaign } from '../../db/schema/ads.js';
import { PaymentProvidersService } from '../payments/providers.service.js';
import type { ProviderId } from '../payments/payment-provider.interface.js';
import { MediaError, MediaService } from '../media/media.service.js';

export class AdError extends Error {
  constructor(
    message: string,
    readonly code: 'invalid_input' | 'not_found' | 'unavailable',
  ) {
    super(message);
    this.name = 'AdError';
  }
}

// 'topstrip' is the thin strip above the home page (one line of text and a
// link); 'homecard' is the first slide of the banner beside the home categories.
// Both are sold like the other slots.
export type Placement = 'leaderboard' | 'mpu' | 'inline' | 'topstrip' | 'homecard';
const PLACEMENTS: readonly Placement[] = ['leaderboard', 'mpu', 'inline', 'topstrip', 'homecard'];

export interface ServedAd {
  id: string;
  imageUrl: string;
  clickUrl: string;
  headline: string | null;
  advertiser: string;
}
export interface BookInput {
  advertiserName: string;
  advertiserContact?: string;
  imageUrl: string;
  clickUrl: string;
  headline?: string;
  placement: Placement;
  categorySlug?: string;
  days: number;
}
/** GTM-07: a campaign the team sold, with its own dates and agreed price. */
export interface StaffCampaignInput {
  advertiserName: string;
  advertiserContact?: string;
  imageUrl: string;
  clickUrl: string;
  headline?: string;
  placement: Placement;
  categorySlug?: string;
  startsAt: string;
  endsAt: string;
  /** Agreed total for the whole campaign, in meticais, without VAT. */
  priceMt: number;
  invoiceRef?: string;
}
/** Another live or booked campaign in the same slot and dates (exclusivity). */
export interface CampaignOverlap {
  id: string;
  advertiserName: string;
  startsAt: string;
  endsAt: string;
}
/** What the advertiser's private report link shows (GTM-07). */
export interface CampaignReport {
  advertiserName: string;
  placement: string;
  categorySlug: string | null;
  headline: string | null;
  startsAt: string;
  endsAt: string;
  state: 'scheduled' | 'live' | 'ended';
  impressions: number;
  clicks: number;
}
export interface CampaignAdmin {
  id: string;
  advertiserName: string;
  placement: string;
  categorySlug: string | null;
  status: string;
  startsAt: string;
  endsAt: string;
  priceCents: number;
  impressions: number;
  clicks: number;
  invoiceRef: string | null;
  /** Path of the advertiser's private report, when the campaign has one. */
  reportPath: string | null;
}

// Example rate card (demo), cents per day, by placement.
const RATE_PER_DAY: Record<Placement, number> = {
  leaderboard: 50000, // 500 MT/day
  mpu: 30000, // 300 MT/day
  inline: 40000, // 400 MT/day
  topstrip: 80000, // 800 MT/day
  homecard: 100000, // 1 000 MT/day
};

@Injectable()
export class AdsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly providers: PaymentProvidersService,
    private readonly config: ConfigService<AppConfig, true>,
    @Optional() private readonly media: MediaService | null = null,
  ) {}

  /** Pick a live campaign for a slot (targeted to the category or untargeted),
   *  count an impression, and return the creative. Null → caller shows a house ad. */
  async serve(placement: string, categorySlug?: string, count = true): Promise<ServedAd | null> {
    if (!isPlacement(placement)) return null;
    const nowTs = new Date();
    const catCond =
      categorySlug && categorySlug.trim() !== ''
        ? or(isNull(adCampaign.categorySlug), eq(adCampaign.categorySlug, categorySlug))
        : isNull(adCampaign.categorySlug);

    const rows = await this.db
      .select({
        id: adCampaign.id,
        imageUrl: adCampaign.imageUrl,
        clickUrl: adCampaign.clickUrl,
        headline: adCampaign.headline,
        advertiser: adCampaign.advertiserName,
        categorySlug: adCampaign.categorySlug,
      })
      .from(adCampaign)
      .where(
        and(
          eq(adCampaign.status, 'active'),
          eq(adCampaign.placement, placement),
          lte(adCampaign.startsAt, nowTs),
          gte(adCampaign.endsAt, nowTs),
          catCond,
        ),
      );
    if (rows.length === 0) return null;
    // Prefer a campaign targeted to this category over an untargeted one, then
    // rotate at random within the chosen tier.
    const targeted = rows.filter((r) => r.categorySlug !== null);
    const pool = targeted.length > 0 ? targeted : rows;
    const chosen = pool[Math.floor(Math.random() * pool.length)]!;
    // A robot or a monitor gets the creative but is not counted (GTM-09):
    // advertisers are told how many people saw their campaign.
    if (!count) return toServed(chosen);
    await this.db
      .update(adCampaign)
      .set({ impressions: sql`${adCampaign.impressions} + 1` })
      .where(eq(adCampaign.id, chosen.id));
    return {
      id: chosen.id,
      imageUrl: chosen.imageUrl,
      clickUrl: chosen.clickUrl,
      headline: chosen.headline,
      advertiser: chosen.advertiser,
    };
  }

  /** Count a click and return the destination URL (or null if unknown).
   *  count=false (a robot) returns the URL without counting it. */
  async recordClick(id: string, count = true): Promise<string | null> {
    const rows = await this.db
      .select({ clickUrl: adCampaign.clickUrl })
      .from(adCampaign)
      .where(eq(adCampaign.id, asUuidOrNil(id)))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    if (!count) return row.clickUrl;
    await this.db
      .update(adCampaign)
      .set({ clicks: sql`${adCampaign.clicks} + 1` })
      .where(eq(adCampaign.id, asUuidOrNil(id)));
    return row.clickUrl;
  }

  /** Book a campaign (starts pending until paid/approved). Returns id + price. */
  async book(input: BookInput): Promise<{ id: string; priceCents: number }> {
    const name = (input.advertiserName ?? '').trim();
    const imageUrl = (input.imageUrl ?? '').trim();
    const clickUrl = (input.clickUrl ?? '').trim();
    // Creative may be a hosted https image or an internal /path; the click-through
    // must be an external http(s) URL.
    if (name === '' || !isImageUrl(imageUrl) || !isHttpUrl(clickUrl)) {
      throw new AdError('Nome, imagem (URL) e link (URL) são obrigatórios.', 'invalid_input');
    }
    if (!isPlacement(input.placement)) {
      throw new AdError('Espaço inválido.', 'invalid_input');
    }
    if (
      isGamblingAd(name, input.headline ?? '', clickUrl) &&
      process.env['ADS_ALLOW_GAMBLING'] !== '1'
    ) {
      throw new AdError(
        'A Nhonga não aceita, por agora, publicidade de apostas ou jogos de fortuna.',
        'invalid_input',
      );
    }
    const days = Math.trunc(Number(input.days));
    if (!Number.isFinite(days) || days < 1 || days > 90) {
      throw new AdError('A duração deve ser de 1 a 90 dias.', 'invalid_input');
    }
    const startsAt = new Date();
    const endsAt = new Date(startsAt.getTime() + days * 86_400_000);
    const priceCents = RATE_PER_DAY[input.placement] * days;
    const id = randomUUID();
    await this.db.insert(adCampaign).values({
      id,
      advertiserName: name,
      advertiserContact: input.advertiserContact?.trim() || null,
      imageUrl,
      clickUrl,
      headline: input.headline?.trim() || null,
      placement: input.placement,
      categorySlug: input.categorySlug?.trim() || null,
      startsAt,
      endsAt,
      priceCents,
      status: 'pending',
    });
    return { id, priceCents };
  }

  /** Self-serve booking: validate the payment method, book, settle (mock) and
   *  activate. Returns a receipt. Real wallet billing is partnership-gated. */
  async bookAndPay(
    input: BookInput,
    paymentMethod: string,
  ): Promise<{ id: string; priceCents: number; status: string; endsAt: string }> {
    const method = paymentMethod as ProviderId;
    if (this.providers.get(method) === undefined) {
      throw new AdError('Método de pagamento inválido.', 'invalid_input');
    }
    if (this.config.get('paymentsMode', { infer: true }) !== 'mock') {
      throw new AdError('Os pagamentos de publicidade ainda não estão disponíveis.', 'unavailable');
    }
    const { id, priceCents } = await this.book(input);
    // Mock: settle immediately and go live.
    await this.activate(id);
    const days = Math.trunc(Number(input.days));
    const endsAt = new Date(Date.now() + days * 86_400_000).toISOString();
    return { id, priceCents, status: 'active', endsAt };
  }

  /** Activate a campaign (after payment/approval). */
  async activate(id: string): Promise<void> {
    const res = await this.db
      .update(adCampaign)
      .set({ status: 'active', updatedAt: new Date() })
      .where(eq(adCampaign.id, asUuidOrNil(id)))
      .returning({ id: adCampaign.id });
    if (res.length === 0) throw new AdError('Campanha não encontrada.', 'not_found');
  }

  /**
   * Staff (GTM-07): put on the site a campaign the team sold. Production has
   * no self-serve payment for advertising, so this is how a signed order goes
   * live: the agreed price, its own start (a campaign can wait for 1 January)
   * and an invoice reference. It is active at once and the site shows it only
   * between start and end. Returns the advertiser's private report path and
   * any other campaign in the same slot and dates, so the team can keep the
   * sector exclusivity it sold.
   */
  async createByStaff(
    input: StaffCampaignInput,
  ): Promise<{ campaign: CampaignAdmin; overlaps: CampaignOverlap[] }> {
    const name = (input.advertiserName ?? '').trim();
    let imageUrl = (input.imageUrl ?? '').trim();
    const clickUrl = (input.clickUrl ?? '').trim();
    const uploaded = imageUrl.startsWith('data:');
    if (name === '' || (!uploaded && !isImageUrl(imageUrl)) || !isHttpUrl(clickUrl)) {
      throw new AdError('Nome, imagem e link (URL) são obrigatórios.', 'invalid_input');
    }
    if (!isPlacement(input.placement)) throw new AdError('Espaço inválido.', 'invalid_input');
    if (
      isGamblingAd(name, input.headline ?? '', clickUrl) &&
      process.env['ADS_ALLOW_GAMBLING'] !== '1'
    ) {
      throw new AdError(
        'A Nhonga não aceita, por agora, publicidade de apostas ou jogos de fortuna.',
        'invalid_input',
      );
    }
    const startsAt = parseInstant(input.startsAt);
    const endsAt = parseInstant(input.endsAt);
    if (startsAt === null || endsAt === null) {
      throw new AdError(
        'Datas inválidas. Use, por exemplo, 2027-01-01T00:00+02:00.',
        'invalid_input',
      );
    }
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new AdError('O fim tem de ser depois do início.', 'invalid_input');
    }
    if (endsAt.getTime() <= Date.now()) {
      throw new AdError('Essa campanha já terminou.', 'invalid_input');
    }
    if (endsAt.getTime() - startsAt.getTime() > 366 * 86_400_000) {
      throw new AdError('Uma campanha dura no máximo um ano.', 'invalid_input');
    }
    const price = Number(input.priceMt);
    if (!Number.isFinite(price) || price < 0 || price > 100_000_000) {
      throw new AdError('Preço inválido.', 'invalid_input');
    }
    const category = input.categorySlug?.trim() || null;
    if (uploaded) {
      // The picture the team chose, cleaned and stored like listing photos.
      if (!this.media) throw new AdError('Não é possível guardar imagens.', 'unavailable');
      try {
        imageUrl = `/api/media/${await this.media.storeDataUrl(imageUrl)}`;
      } catch (e) {
        if (e instanceof MediaError) throw new AdError(e.message, 'invalid_input');
        throw e;
      }
    }

    const overlaps = await this.db
      .select({
        id: adCampaign.id,
        advertiserName: adCampaign.advertiserName,
        startsAt: adCampaign.startsAt,
        endsAt: adCampaign.endsAt,
      })
      .from(adCampaign)
      .where(
        and(
          eq(adCampaign.status, 'active'),
          eq(adCampaign.placement, input.placement),
          category === null
            ? isNull(adCampaign.categorySlug)
            : or(isNull(adCampaign.categorySlug), eq(adCampaign.categorySlug, category)),
          lte(adCampaign.startsAt, endsAt),
          gte(adCampaign.endsAt, startsAt),
        ),
      )
      .limit(20);

    const id = randomUUID();
    const [row] = await this.db
      .insert(adCampaign)
      .values({
        id,
        advertiserName: name,
        advertiserContact: input.advertiserContact?.trim() || null,
        imageUrl,
        clickUrl,
        headline: input.headline?.trim() || null,
        placement: input.placement,
        categorySlug: category,
        startsAt,
        endsAt,
        priceCents: Math.round(price * 100),
        status: 'active',
        reportToken: randomBytes(32).toString('base64url'),
        invoiceRef: input.invoiceRef?.trim() || null,
      })
      .returning();
    return {
      campaign: toAdmin(row!),
      overlaps: overlaps.map((o) => ({
        id: o.id,
        advertiserName: o.advertiserName,
        startsAt: o.startsAt.toISOString(),
        endsAt: o.endsAt.toISOString(),
      })),
    };
  }

  /** The advertiser's report, by the private token in its link (GTM-07). */
  async report(token: string): Promise<CampaignReport | null> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const [r] = await this.db
      .select()
      .from(adCampaign)
      .where(eq(adCampaign.reportToken, token))
      .limit(1);
    if (!r) return null;
    const now = Date.now();
    const state: CampaignReport['state'] =
      r.status === 'ended' || r.endsAt.getTime() <= now
        ? 'ended'
        : r.startsAt.getTime() > now
          ? 'scheduled'
          : 'live';
    return {
      advertiserName: r.advertiserName,
      placement: r.placement,
      categorySlug: r.categorySlug,
      headline: r.headline,
      startsAt: r.startsAt.toISOString(),
      endsAt: r.endsAt.toISOString(),
      state,
      impressions: r.impressions,
      clicks: r.clicks,
    };
  }

  /** Admin-lite: all campaigns with their stats. */
  async listAdmin(): Promise<CampaignAdmin[]> {
    const rows = await this.db
      .select()
      .from(adCampaign)
      .orderBy(desc(adCampaign.createdAt))
      .limit(200);
    return rows.map(toAdmin);
  }

  /**
   * Staff: take a campaign off the site now (a creative that should not be
   * shown, an advertiser who asked). It stays in the list as ended, with its
   * numbers; nothing is refunded here (see docs/runbooks/reembolsos.md).
   * Ending one that has already ended changes nothing.
   */
  async end(id: string): Promise<CampaignAdmin> {
    const key = asUuidOrNil(id);
    const updated = await this.db
      .update(adCampaign)
      .set({ status: 'ended', updatedAt: new Date() })
      .where(and(eq(adCampaign.id, key), ne(adCampaign.status, 'ended')))
      .returning();
    const row =
      updated[0] ??
      (await this.db.select().from(adCampaign).where(eq(adCampaign.id, key)).limit(1))[0];
    if (!row) throw new AdError('Campanha não encontrada.', 'not_found');
    return toAdmin(row);
  }

  rateCard(): Record<Placement, number> {
    return RATE_PER_DAY;
  }
}

function isPlacement(v: string): v is Placement {
  return (PLACEMENTS as readonly string[]).includes(v);
}
function isHttpUrl(v: string): boolean {
  return /^https?:\/\/.+/i.test(v);
}
function isImageUrl(v: string): boolean {
  return /^https?:\/\/.+/i.test(v) || /^\/[^/].*/.test(v);
}
const NIL_UUID = '00000000-0000-0000-0000-000000000000';
function asUuidOrNil(value: string): string {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value
    : NIL_UUID;
}

/**
 * Gambling advertising (P0-17). Until a legal opinion sets the rules (age
 * gate, licence check, placement limits), betting and casino ads are refused.
 * ADS_ALLOW_GAMBLING=1 lifts this once those rules exist. A keyword check is
 * crude on purpose: it errs towards refusing, and a person reviews the rest.
 */
const GAMBLING =
  /(?<![\p{L}\p{N}])(apostas?|[\p{L}\p{N}]*bet(?:s|ting)?|casinos?|cassino|slots?|roleta|jackpot|lotaria|bookmakers?|placard)(?![\p{L}\p{N}])/iu;

export function isGamblingAd(...texts: string[]): boolean {
  return texts.some((t) => GAMBLING.test(t.replace(/[._/-]+/g, ' ')));
}

function toServed(r: {
  id: string;
  imageUrl: string;
  clickUrl: string;
  headline: string | null;
  advertiser: string;
}): ServedAd {
  return {
    id: r.id,
    imageUrl: r.imageUrl,
    clickUrl: r.clickUrl,
    headline: r.headline,
    advertiser: r.advertiser,
  };
}

/** An ISO 8601 date-time with a time zone (or a bare date, read as UTC). */
function parseInstant(v: string): Date | null {
  const s = (v ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2}))?$/.test(s))
    return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toAdmin(r: typeof adCampaign.$inferSelect): CampaignAdmin {
  return {
    id: r.id,
    advertiserName: r.advertiserName,
    placement: r.placement,
    categorySlug: r.categorySlug,
    status: r.status,
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt.toISOString(),
    priceCents: r.priceCents,
    impressions: r.impressions,
    clicks: r.clicks,
    invoiceRef: r.invoiceRef ?? null,
    reportPath: r.reportToken ? `/anunciar/relatorio/${r.reportToken}` : null,
  };
}
