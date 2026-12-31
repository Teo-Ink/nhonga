// Server-side data access for the storefront. Runs in Next server components,
// so it talks to the API over the private network, never from the browser.

import { forwardedFor } from './client-ip';
import { isRobotRequest } from './robots-ua';

const API_URL = process.env.API_URL ?? 'http://localhost:3000';

export interface Image {
  url: string;
  width: number;
  height: number;
  lqip?: string;
  alt?: string;
}
export interface VendorSummary {
  id: string;
  slug: string;
  displayName: string;
  isVerified: boolean;
  /** Paid "Loja Pro" subscription active — shows the premium selo. */
  isPro?: boolean;
  ratingAvg: number | null;
  ratingCount: number;
  /** Channels the seller offers, without the digits (PRIV-01): the numbers
   *  come from /api/contact when the visitor asks. Detail and shop only. */
  contact?: { whatsapp: boolean; phone: boolean; hint: string | null };
  /** When the seller joined (ISO). Listing detail only. */
  memberSince?: string;
}
export interface ListingStats {
  views: number;
  contacts: number;
  shares: number;
}
export interface ProductListItem {
  id: string;
  slug: string;
  title: string;
  priceCents: number;
  compareAtCents?: number;
  discountPercent: number | null;
  image?: Image;
  ratingAvg: number | null;
  ratingCount: number;
  inStock: boolean;
  freeDelivery: boolean;
  location: string | null;
  postedAt: string | null;
  featured: boolean;
  views: number;
  bannerUrl: string | null;
  attributes: Record<string, string>;
  category: { slug: string; name: string };
  vendor: VendorSummary;
}
export interface ProductVariant {
  id: string;
  sku: string;
  options: Record<string, string>;
  priceCents: number;
  compareAtCents?: number;
  stockQuantity: number;
  inStock: boolean;
}
export interface OptionGroup {
  name: string;
  values: { value: string; available: boolean }[];
}
export interface ProductDetail extends ProductListItem {
  category: { slug: string; name: string };
  description: string;
  attributes: Record<string, string>;
  /** Nhonga has this phone's IMEI (TRUST-01). */
  imeiOnFile?: boolean;
  images: Image[];
  variants: ProductVariant[];
  options: OptionGroup[];
  stats: ListingStats;
  bannerUrl: string | null;
}

/** A filterable, typed field defined for a category (e.g. Viaturas → marca). */
export interface CategoryAttribute {
  key: string;
  label: string;
  dataType: 'text' | 'number' | 'boolean' | 'enum';
  options: string[] | null;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// Server-side fetch with a single retry on a *transient* failure (a network
// error or a 5xx — e.g. the API briefly restarting), so a one-off blip doesn't
// blank a whole page. A 4xx (like 404) is a definitive answer and is surfaced
// immediately; the "API 404 for …" message shape is relied on by callers.
async function get<T>(path: string): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${API_URL}/v1${path}`, {
        headers: { 'accept-language': 'pt', ...(await forwardedFor()) },
        // Always fresh in the local test env; production would cache per D-09.
        cache: 'no-store',
      });
    } catch (e) {
      lastErr = e; // connection error — the API may be restarting
      if (attempt === 0) await sleep(250);
      continue;
    }
    if (res.ok) return (await res.json()) as T;
    if (res.status < 500) throw new Error(`API ${res.status} for ${path}`);
    lastErr = new Error(`API ${res.status} for ${path}`);
    if (attempt === 0) await sleep(250);
  }
  throw lastErr;
}

// ── A short memory for answers every visitor shares (R4, PERF-03-A) ──
// The load test showed the web task, not the API or the database, is what
// fills up: each page view made about a dozen API calls, most of them for
// things that are the same for everybody and change rarely (the list of
// provinces, the counts on the home page, the cover photo of a category).
// Those are remembered here for a short time, per web task.
//
// Never put anything personal here, nor anything that counts (an advert served
// is an impression), nor the listing feed (a seller expects to see a new
// listing at once). A failed load is not remembered.
const remembered = new Map<string, { until: number; value: Promise<unknown> }>();
const MEMORY_OFF = process.env.WEB_DATA_MEMORY === 'off';
export function rememberFor<T>(key: string, ms: number, load: () => Promise<T>): Promise<T> {
  if (MEMORY_OFF) return load();
  const now = Date.now();
  const hit = remembered.get(key);
  if (hit && hit.until > now) return hit.value as Promise<T>;
  const value = load();
  remembered.set(key, { until: now + ms, value });
  value.catch(() => {
    if (remembered.get(key)?.value === value) remembered.delete(key);
  });
  return value;
}
const MINUTE = 60_000;

export async function listProducts(): Promise<ProductListItem[]> {
  const data = await get<{ items: ProductListItem[] }>('/catalog/products');
  return data.items;
}

export async function getProduct(slug: string): Promise<ProductDetail> {
  return get<ProductDetail>(`/catalog/products/${encodeURIComponent(slug)}`);
}

/**
 * Whether a visitor can pay for this listing through Nhonga (Compra Protegida).
 * Decides which advice the page gives: paying through us and meeting a
 * stranger with cash are different risks. False when unsure.
 */
export async function getProtectedOn(slug: string): Promise<boolean> {
  return get<{ offer: { available: boolean } | null }>(
    `/purchases/offer?product=${encodeURIComponent(slug)}`,
  )
    .then((r) => r.offer?.available === true)
    .catch(() => false);
}

/** This price beside similar phones (TRUST-02); null when there are too few. */
export interface PriceCheck {
  verdict: 'very_low' | 'good' | 'normal' | 'high';
  count: number;
  lowCents: number;
  highCents: number;
}
export async function getPriceCheck(slug: string): Promise<PriceCheck | null> {
  return get<{ check: PriceCheck | null }>(
    `/catalog/products/${encodeURIComponent(slug)}/price-check`,
  )
    .then((r) => r.check)
    .catch(() => null);
}

export interface HomeStats {
  listings: number;
  vendors: number;
  verifiedVendors: number;
}
export async function getHomeStats(): Promise<HomeStats> {
  return rememberFor('stats', MINUTE, () => get<HomeStats>('/catalog/stats'));
}

/**
 * The newest photo in a category, for the home page's "Mais procurados" cards;
 * null when the category has none yet. Remembered for five minutes: it only
 * decorates a card, and asking meant a full search per category per visit.
 */
export async function getCategoryCover(slug: string): Promise<string | null> {
  return rememberFor(`cover:${slug}`, 5 * MINUTE, async () => {
    const data = await get<{ items: ProductListItem[] }>(
      `/catalog/products?category=${encodeURIComponent(slug)}&sort=newest&limit=12`,
    );
    return data.items.find((p) => p.image?.url)?.image?.url ?? null;
  });
}

/** Compra Protegida (BUY-01): the terms in force; null where it is off. */
export interface ProtectionInfo {
  maxPriceCents: number;
  categories: string[];
  checkDays: number;
  checkDaysOther: number;
  shipDays: number;
  simulated: boolean;
}
export async function getProtection(): Promise<ProtectionInfo | null> {
  // No answer means no promise: the pages fall back to the plain advice.
  return rememberFor('protection', MINUTE, () =>
    get<{ info: ProtectionInfo | null }>('/purchases/info').then((r) => r.info),
  ).catch(() => null);
}

export async function listProductsByVendor(
  slug: string,
): Promise<{ items: ProductListItem[]; vendor: VendorSummary | null }> {
  const data = await get<{ items: ProductListItem[] }>(
    `/catalog/products?vendor=${encodeURIComponent(slug)}&limit=48`,
  );
  // The vendor header is derived from the products themselves — there is no
  // vendor-detail endpoint yet, so we only show what the catalogue actually
  // knows (name, verified, rating). No invented bio or location.
  return { items: data.items, vendor: data.items[0]?.vendor ?? null };
}

/** A per-attribute filter value: an exact string (text/enum) or a numeric range. */
export type AttributeFilter = string | { min?: number; max?: number };

export interface SearchParams {
  q?: string;
  category?: string;
  sort?: string;
  inStock?: boolean;
  minPrice?: number;
  maxPrice?: number;
  /** Province code — location search. */
  province?: string;
  /** District id — finer location search. */
  district?: string;
  /** Page of results, from 1 (SEO-01). */
  page?: number;
  /** Per-category attribute filters, e.g. { marca: 'Honda', ano: { min: 2015 } }. */
  attributes?: Record<string, AttributeFilter>;
}

export interface Province {
  code: string;
  name: string;
}
export interface District {
  id: string;
  name: string;
  province: string;
}
export async function getProvinces(): Promise<Province[]> {
  return rememberFor('provinces', 10 * MINUTE, () => get<Province[]>('/catalog/provinces'));
}
export async function getDistricts(): Promise<District[]> {
  return rememberFor('districts', 10 * MINUTE, () => get<District[]>('/catalog/districts'));
}

/** A Nhonga Pro plan as sold (PRO-01). Prices in cents of MT, VAT included. */
export interface ProPlan {
  code: string;
  name: string;
  priceCents: number;
  durationDays: number;
  listingLimit: number | null;
  restrictedLimit: number | null;
  monthlyBoosts: number;
  photoLimit: number;
  price3Cents: number;
  price12Cents: number;
}
export async function getProPlans(): Promise<ProPlan[]> {
  return get<ProPlan[]>('/subscriptions/plans');
}

export interface SearchResult {
  items: ProductListItem[];
  total: number;
  /** Set when the API corrected the spelling to find matches ("toyta" → "toyota"). */
  correctedQuery?: string | null;
  /** Matches per category for a text query (OLX-style "Viaturas (5)" chips). */
  categoryCounts?: { slug: string; name: string; count: number }[];
}

/** Listings per results page: the API's own default. */
export const PAGE_SIZE = 24;
/** The API stops at 2 000 results; past that, people narrow the search. */
export const MAX_PAGE = Math.floor(2000 / PAGE_SIZE);

/** ?page= as a number from 1; null when it is not a page that can exist. */
export function pageNumber(raw: string | undefined): number | null {
  if (raw === undefined || raw === '') return 1;
  if (!/^[1-9]\d{0,3}$/.test(raw)) return null;
  const n = Number(raw);
  return n <= MAX_PAGE ? n : null;
}

function pageCursor(page: number): string {
  return `c1.${Buffer.from(String((page - 1) * PAGE_SIZE)).toString('base64url')}`;
}

/** Every active listing's address, for the site map (SEO-01). */
export async function getSitemapEntries(): Promise<
  { slug: string; shop: string; updatedAt: string }[]
> {
  return rememberFor('sitemap', 10 * MINUTE, () => get('/catalog/sitemap'));
}

export async function searchProducts(p: SearchParams): Promise<SearchResult> {
  const qs = new URLSearchParams();
  if (p.q) qs.set('q', p.q);
  if (p.category) qs.set('category', p.category);
  if (p.province) qs.set('province', p.province);
  if (p.district) qs.set('district', p.district);
  if (p.sort) qs.set('sort', p.sort);
  if (p.inStock) qs.set('inStock', 'true');
  if (p.page && p.page > 1) qs.set('cursor', pageCursor(p.page));
  if (p.minPrice !== undefined) qs.set('minPrice', String(p.minPrice));
  if (p.maxPrice !== undefined) qs.set('maxPrice', String(p.maxPrice));
  if (p.attributes && Object.keys(p.attributes).length > 0) {
    qs.set('attributes', JSON.stringify(p.attributes));
  }
  const data = await get<SearchResult>(`/catalog/products?${qs.toString()}`);
  return {
    items: data.items,
    total: data.total,
    correctedQuery: data.correctedQuery ?? null,
    categoryCounts: data.categoryCounts ?? [],
  };
}

export interface VendorReview {
  id: string;
  author: string;
  rating: number;
  comment: string | null;
  productSlug: string | null;
  createdAt: string;
}
export interface VendorReviewList {
  items: VendorReview[];
  summary: { ratingAvg: number | null; ratingCount: number };
}

/** Published reviews + rating summary for a vendor. */
export async function getVendorReviews(vendorId: string): Promise<VendorReviewList> {
  try {
    return await get<VendorReviewList>(`/vendors/${encodeURIComponent(vendorId)}/reviews`);
  } catch {
    return { items: [], summary: { ratingAvg: null, ratingCount: 0 } };
  }
}

export interface ShopDetail {
  slug: string;
  displayName: string;
  isVerified: boolean;
  isPro: boolean;
  /** "Loja fundadora" number (GROW-09), or null. */
  founderNumber?: number | null;
  ratingAvg: number | null;
  ratingCount: number;
  location: string | null;
  memberSince: string;
  activeCount: number;
  soldCount: number;
  contact?: { whatsapp: boolean; phone: boolean; hint: string | null };
}

/** Public shop detail (header, trust, contact, stats), or null. */
export async function getShopDetail(slug: string): Promise<ShopDetail | null> {
  try {
    return await get<ShopDetail | null>(`/catalog/shops/${encodeURIComponent(slug)}`);
  } catch {
    return null;
  }
}

export interface ServedAd {
  id: string;
  imageUrl: string;
  headline: string | null;
  advertiser: string;
}

export interface AdCampaignAdmin {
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
}

/** All ad campaigns with their stats (ops/admin view). */
export async function getAdCampaigns(): Promise<AdCampaignAdmin[]> {
  try {
    return await get<AdCampaignAdmin[]>('/ads/admin');
  } catch {
    return [];
  }
}

/** The advertiser's private report (GTM-07), or null for an unknown link. */
export interface AdReport {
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
export async function getAdReport(token: string): Promise<AdReport | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  try {
    return await get<AdReport>(`/ads/report/${token}`);
  } catch {
    return null;
  }
}

/** Example rate card (cents/day) per placement, for the booking form. */
export async function getAdPlans(): Promise<Record<string, number>> {
  try {
    return await get<Record<string, number>>('/ads/plans');
  } catch {
    return { leaderboard: 50000, mpu: 30000, inline: 40000, topstrip: 80000, homecard: 100000 };
  }
}

/** Serve a live ad creative for a slot (counts an impression). Null → house ad. */
export async function getAd(placement: string, category?: string): Promise<ServedAd | null> {
  try {
    const qs = new URLSearchParams({ placement });
    if (category) qs.set('category', category);
    // A robot sees the campaign but is not counted (GTM-09).
    if (await isRobotRequest()) qs.set('count', '0');
    const data = await get<{ ad: ServedAd | null }>(`/ads?${qs.toString()}`);
    return data.ad;
  } catch {
    return null;
  }
}

/** Filterable attributes for a category — drives the per-vertical filter rail. */
export async function getCategoryAttributes(slug: string): Promise<CategoryAttribute[]> {
  try {
    return await get<CategoryAttribute[]>(
      `/catalog/categories/${encodeURIComponent(slug)}/attributes`,
    );
  } catch {
    return [];
  }
}

export { API_URL };
