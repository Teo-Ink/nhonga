import * as SecureStore from 'expo-secure-store';
import type { CheckoutState } from './checkout';
import type { ListingOffer, Purchase } from './purchases';
import { assertReleaseApiUrl } from './release-config';
import { getLang, t } from './i18n';

// The API base URL. Set EXPO_PUBLIC_API_URL to your machine's LAN address when
// running on a physical device (localhost points at the phone itself), e.g.
// EXPO_PUBLIC_API_URL="http://192.168.1.10:3000".
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';
/** Versioned API base (P2-11): every call goes to /v1. */
const API = `${API_URL}/v1`;

assertReleaseApiUrl(API_URL, typeof __DEV__ !== 'undefined' ? __DEV__ : true);

const TOKEN_KEY = 'nhonga_session';

// ── Types (mirror the catalogue API) ──────────────────────────────
export interface ProductImage {
  url: string;
  alt: string | null;
}
export interface ProductListItem {
  id: string;
  slug: string;
  title: string;
  priceCents: number;
  compareAtCents: number | null;
  discountPercent: number | null;
  image: ProductImage | null;
  inStock: boolean;
  location: string | null;
  vendor: { displayName: string };
  featured?: boolean;
  views?: number;
  bannerUrl?: string | null;
  category?: { slug: string; name: string };
  /** When the listing was published (ISO), for "há 2 dias". */
  postedAt?: string | null;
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
  description: string | null;
  /** Nhonga has this phone's IMEI (TRUST-01). */
  imeiOnFile?: boolean;
  images: ProductImage[];
  attributes: Record<string, string>;
  ratingAvg: number;
  ratingCount: number;
  vendor: {
    displayName: string;
    slug: string;
    contact?: SellerChannels;
    isVerified?: boolean;
    isPro?: boolean;
    /** When the seller joined (ISO). */
    memberSince?: string | null;
  };
  variants: ProductVariant[];
  options: OptionGroup[];
  stats: { views: number; contacts: number; shares: number };
}
/**
 * The price as a buyer should read it (UX-16): a listing posted "A combinar"
 * or "Grátis" has no amount, so it shows that word instead of "0,00 MT".
 */
export function priceLabel(
  priceCents: number,
  attributes: Record<string, string> | null | undefined,
): string {
  if (priceCents > 0) return formatMZN(priceCents);
  const word = attributes?.['Preço'];
  return word === 'Grátis' || word === 'A combinar' ? t(word) : formatMZN(priceCents);
}
export interface AuthUser {
  id: string;
  displayName: string;
  phoneE164: string;
}
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

async function get<T>(path: string, auth = false): Promise<T> {
  const headers: Record<string, string> = { 'accept-language': getLang() };
  if (auth) {
    const token = await getToken();
    if (token) headers['authorization'] = `Bearer ${token}`;
  }
  const res = await fetch(`${API}${path}`, { headers });
  if (!res.ok) throw new Error(`GET ${path} → ${res.status}`);
  return (await res.json()) as T;
}

async function post<T>(
  path: string,
  body: unknown,
  auth = false,
  idempotencyKey?: string,
): Promise<T> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'accept-language': getLang(),
    ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
  };
  if (auth) {
    const token = await getToken();
    if (token) headers['authorization'] = `Bearer ${token}`;
  }
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string; detail?: string };
  if (!res.ok) throw new Error(data.detail ?? data.message ?? `POST ${path} → ${res.status}`);
  return data;
}

// ── Session token (SecureStore) ───────────────────────────────────
// SecureStore has no web implementation, so on Expo web the setItem/getItem
// calls throw and the token would be lost. We keep an in-memory fallback so the
// session at least works within a running web session (it still won't survive a
// full page reload there — use a native build for persistent sessions).
let memToken: string | null = null;

export async function getToken(): Promise<string | null> {
  try {
    const stored = await SecureStore.getItemAsync(TOKEN_KEY);
    if (stored) return stored;
  } catch {
    /* secure store unavailable (e.g. web) — fall back to memory */
  }
  return memToken;
}
export async function setToken(token: string): Promise<void> {
  memToken = token;
  try {
    await SecureStore.setItemAsync(TOKEN_KEY, token);
  } catch {
    /* ignore — kept in memory */
  }
}
export async function clearToken(): Promise<void> {
  memToken = null;
  try {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

// ── Endpoints ─────────────────────────────────────────────────────
export type SortKey = 'relevance' | 'newest' | 'price_asc' | 'price_desc' | 'rating';
export interface ListOptions {
  limit?: number;
  q?: string;
  category?: string;
  vendor?: string;
  sort?: SortKey;
  minPriceCents?: number;
  maxPriceCents?: number;
  /** Province code (e.g. MPM), to show listings from one province only. */
  province?: string;
  /** Only these listings, at most 100 (favourites, AUD-67). */
  ids?: readonly string[];
}
export function listProducts(
  opts: ListOptions = {},
): Promise<{ items: ProductListItem[]; total?: number }> {
  const p = new URLSearchParams();
  p.set('limit', String(opts.limit ?? 48));
  if (opts.q && opts.q.trim()) p.set('q', opts.q.trim());
  if (opts.category) p.set('category', opts.category);
  if (opts.vendor) p.set('vendor', opts.vendor);
  if (opts.sort && opts.sort !== 'relevance') p.set('sort', opts.sort);
  if (typeof opts.minPriceCents === 'number') p.set('minPrice', String(opts.minPriceCents));
  if (typeof opts.maxPriceCents === 'number') p.set('maxPrice', String(opts.maxPriceCents));
  if (opts.province) p.set('province', opts.province);
  if (opts.ids) p.set('ids', opts.ids.slice(-100).join(','));
  return get(`/catalog/products?${p.toString()}`);
}

export interface Province {
  code: string;
  name: string;
}
/** The provinces, by name, for the place picker. */
export function listProvinces(): Promise<Province[]> {
  return get('/catalog/provinces');
}

// Public seller storefront details (header, rating, counts, contact).
export interface Shop {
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
  contact?: SellerChannels;
}

/** Channels a seller offers, without the digits (PRIV-01). */
export interface SellerChannels {
  whatsapp: boolean;
  phone: boolean;
  hint: string | null;
}
export interface SellerNumbers {
  whatsapp: string | null;
  phone: string | null;
}
/**
 * The seller's numbers, asked for when the user taps WhatsApp or Ligar. The
 * API counts it as a contact and limits how many a person may ask for.
 * Returns null when it cannot be shown now (limit reached or no network).
 */
export async function revealContact(
  target: { productSlug: string } | { vendorSlug: string },
): Promise<SellerNumbers | null> {
  try {
    return await post<SellerNumbers>('/catalog/contacts', target);
  } catch {
    return null;
  }
}
export function getShop(slug: string): Promise<Shop | null> {
  return get(`/catalog/shops/${encodeURIComponent(slug)}`);
}

// AI search: derive a catalogue query (+ category) from a photo (or text).
export interface AiSearchResult {
  query: string;
  category?: string;
  /** Filters read out of a sentence (AI mode). Prices in cents. */
  province?: string;
  minPriceCents?: number;
  maxPriceCents?: number;
  sort?: string;
  configured: boolean;
}
export function aiSearch(payload: { text?: string; image?: string }): Promise<AiSearchResult> {
  return post('/assistant/search-query', payload);
}
export function getProduct(slug: string): Promise<ProductDetail> {
  return get(`/catalog/products/${encodeURIComponent(slug)}`);
}

// ── Seller: my shop + listings (requires a session) ───────────────
export interface MineItem {
  id: string;
  slug: string;
  title: string;
  priceCents: number;
  imageUrl: string | null;
  status: string;
  inStock: boolean;
  views: number;
  contacts: number;
  featured?: boolean;
  featuredUntil?: string | null;
}
export interface MineResponse {
  shop: { slug: string; displayName: string } | null;
  stats: {
    active: number;
    sold: number;
    views: number;
    contacts: number;
    ratingAvg: number | null;
    ratingCount: number;
  };
  items: MineItem[];
}
export function myListings(): Promise<MineResponse> {
  return get('/catalog/mine/products', true);
}
/** The signed-in seller's shop, or null before the first listing. */
export function myShop(): Promise<{ slug: string; displayName: string } | null> {
  return get('/catalog/mine/shop', true);
}

export interface District {
  id: string;
  name: string;
  /** The province's code. */
  province: string;
}
/** Every district, for the province → district choice on the listing form. */
export function listDistricts(): Promise<District[]> {
  return get('/catalog/districts');
}

export interface CategoryField {
  key: string;
  label: string;
  dataType: 'text' | 'number' | 'boolean' | 'enum';
  options: string[] | null;
}
/** The extra fields a category asks for (make, year, rooms…). */
export function categoryFields(slug: string): Promise<CategoryField[]> {
  return get(`/catalog/categories/${encodeURIComponent(slug)}/attributes?form=1`);
}

export interface NewListing {
  title: string;
  category: string;
  description: string;
  priceCents: number;
  stock: number;
  /** Photos as data URLs, the cover first. */
  photos: string[];
  districtId: string;
  attributes: Record<string, string>;
  shopName?: string;
}
export type CreateListingResult =
  /** `review`: held by the safety checks until the team looks (AI-09). */
  | { ok: true; id: string; slug: string; review: boolean }
  /** `status` 0 = the request never reached the server. */
  | { ok: false; status: number; code?: string; message?: string };

/**
 * Publish a listing. Never throws: the form needs to tell "sign in again"
 * from "daily limit" from "no connection", so the status and the server's
 * code come back as data.
 */
export async function createListing(input: NewListing): Promise<CreateListingResult> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401 };
  let res: Response;
  try {
    res = await fetch(`${API}/catalog/products`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'accept-language': getLang(),
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(input),
    });
  } catch {
    return { ok: false, status: 0 };
  }
  const data = (await res.json().catch(() => ({}))) as {
    id?: unknown;
    slug?: unknown;
    status?: unknown;
    code?: unknown;
    message?: unknown;
    detail?: unknown;
  };
  if (res.ok && typeof data.id === 'string' && typeof data.slug === 'string') {
    return { ok: true, id: data.id, slug: data.slug, review: data.status === 'pending_review' };
  }
  const message =
    typeof data.detail === 'string'
      ? data.detail
      : typeof data.message === 'string'
        ? data.message
        : undefined;
  return {
    ok: false,
    // A 2xx without an id is a server fault as far as the form is concerned.
    status: res.ok ? 500 : res.status,
    ...(typeof data.code === 'string' ? { code: data.code } : {}),
    ...(message ? { message } : {}),
  };
}

/** Why the server refused, for the seller to read; null when it worked. */
async function refusal(res: Response): Promise<string | null> {
  if (res.ok) return null;
  const d = (await res.json().catch(() => ({}))) as { message?: unknown; detail?: unknown };
  const m = d.detail ?? d.message;
  return typeof m === 'string' ? m : 'Não foi possível guardar. Tente novamente.';
}

export async function setListingStatus(
  id: string,
  status: 'active' | 'sold' | 'archived',
): Promise<string | null> {
  const token = await getToken();
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers['authorization'] = `Bearer ${token}`;
  const res = await fetch(`${API}/catalog/products/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status }),
  });
  return refusal(res);
}
export async function removeListing(id: string): Promise<string | null> {
  const token = await getToken();
  const headers: Record<string, string> = {};
  if (token) headers['authorization'] = `Bearer ${token}`;
  const res = await fetch(`${API}/catalog/products/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
  return refusal(res);
}
// ── AI Banner Studio ──────────────────────────────────────────────
export interface BannerQuota {
  used: number;
  limit: number;
  remaining: number;
  isPro: boolean;
  pointCost: number;
}
export interface BannerVariant {
  id: string;
  preset: string;
  ratio: string;
  spec: { headline: string; subheadline: string; cta: string };
}
export interface GenerateBannerResult {
  variants: BannerVariant[];
  aiUsed: boolean;
  quota: BannerQuota;
}
/** Public SVG url for a banner (native renders it via expo-image). */
export function bannerSvgUrl(id: string): string {
  return `${API}/banners/${encodeURIComponent(id)}.svg`;
}
export function bannerQuota(): Promise<BannerQuota> {
  return get('/banners/quota', true);
}
export function generateBanner(input: {
  productId: string;
  ratio: string;
  preset: string;
  prompt?: string;
}): Promise<GenerateBannerResult> {
  return post('/banners/generate', input, true);
}
export function applyBanner(bannerId: string): Promise<{ bannerId: string }> {
  return post('/banners/apply', { bannerId }, true);
}

export function requestOtp(
  phone: string,
  reader: { appHash?: string } = {},
): Promise<{
  challengeId: string;
  channel?: 'whatsapp' | 'sms';
  autoRead?: boolean;
  devCode?: string;
}> {
  return post('/auth/otp/request', { phone, ...reader });
}
/** `transferConsent`: the box ticked on the sign-in screen (LEGAL-01). */
export function verifyOtp(
  challengeId: string,
  code: string,
  transferConsent = false,
): Promise<{ sessionToken: string; user: AuthUser }> {
  return post('/auth/otp/verify', {
    challengeId,
    code,
    ...(transferConsent ? { transferConsent: true } : {}),
  });
}
/** Records the data-transfer consent of an account opened with Google or Facebook. */
export function recordTransferConsent(): Promise<{ ok: boolean }> {
  return post('/auth/me/consent', { transfer: true }, true);
}
/** Google/Facebook, whichever the server has set up (AUTH-13). */
export async function socialProviders(): Promise<('google' | 'facebook')[]> {
  try {
    const r = await get<{ providers?: string[] }>('/auth/social/providers');
    return (r.providers ?? []).filter(
      (p): p is 'google' | 'facebook' => p === 'google' || p === 'facebook',
    );
  } catch {
    return [];
  }
}
/** Swap the one-time code from the website, with the app's secret, for a session. */
export function exchangeAppCode(
  code: string,
  verifier: string,
): Promise<{ sessionToken: string; user: AuthUser; created: boolean }> {
  return post('/auth/app/exchange', { code, verifier });
}
/** The API answers with the account itself. Reading `user` out of it, as this
 *  did, showed people signed out every time the app was opened (AUD-74). */
export async function me(): Promise<{ user: AuthUser | null }> {
  const user = await get<AuthUser>('/auth/me', true);
  return { user: user?.id ? user : null };
}

/** Delete the signed-in account (P0-06). Immediate; every session ends. */
export async function deleteAccount(): Promise<void> {
  const token = await getToken();
  const res = await fetch(`${API}/auth/me`, {
    method: 'DELETE',
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error(t('Não foi possível eliminar a conta. Tente de novo.'));
}

export type ReportReason =
  'fraud' | 'prohibited' | 'spam' | 'wrong_category' | 'offensive' | 'other';

/** Report a listing to the Nhonga team (P0-18). Works without an account. */
export function reportListing(slug: string, reason: ReportReason): Promise<{ ok: true }> {
  return post(`/catalog/products/${encodeURIComponent(slug)}/reports`, { reason }, true);
}
export function chat(messages: ChatMessage[]): Promise<{ reply: string; configured: boolean }> {
  return post('/assistant/chat', { messages });
}

// ── Favourites (server-side, requires a session) ──────────────────
export interface FavoriteItem {
  productId: string;
  slug: string;
  savedPriceCents: number;
}
export function listFavorites(): Promise<FavoriteItem[]> {
  return get('/favorites', true);
}

// ── Seller wallet (balance + loyalty points) ──────────────────────
export interface WalletPackage {
  id: string;
  name: string;
  priceCents: number;
  balanceCents: number;
  points: number;
}
export interface WalletTx {
  id: string;
  kind: string;
  amountCents: number;
  points: number;
  description: string;
  createdAt: string;
}
export interface WalletView {
  hasShop: boolean;
  shopName: string | null;
  balanceCents: number;
  points: number;
  isPro: boolean;
  proUntil: string | null;
  /** pro_basico | pro_loja | pro_stand while a plan is active. */
  proPlan?: string | null;
  transactions: WalletTx[];
}
export function getWallet(): Promise<WalletView> {
  return get('/wallet', true);
}
export function getWalletPackages(): Promise<WalletPackage[]> {
  return get('/wallet/packages');
}
/**
 * A picture address the app can load. The API sends photos that sellers
 * uploaded as the website's own paths ("/api/media/<id>"), which only the
 * website can resolve; on the phone they showed as grey boxes (phone test,
 * 8 December). The same files are served by the API at /v1/media/<id>.
 * Full addresses are kept as they are; any other relative path is dropped.
 */
export function imageUri(url: string | null | undefined): string | null {
  if (!url) return null;
  if (/^(https?:|data:|file:|content:)/i.test(url)) return url;
  if (url.startsWith('/api/')) return `${API}/${url.slice('/api/'.length)}`;
  return null;
}

/** Which wallets can be paid with, and whether payments are simulated. */
export function checkoutMethods(): Promise<{ mode: string; methods: string[] }> {
  return get('/checkout/methods');
}
/**
 * Start a wallet top-up (R1). The API answers with a page to open, where the
 * seller approves the payment; the wallet is credited when the provider
 * confirms. This replaces the test-only POST /wallet/topup, which the API
 * refuses once payments are real.
 */
export function startTopup(
  amountCents: number,
  method: string,
  key?: string,
): Promise<CheckoutState> {
  return post('/checkout/topup', { amountCents, method, returnTo: 'app' }, true, key);
}
/** How a payment stands now. */
export function getCheckout(id: string): Promise<CheckoutState> {
  return get(`/checkout/${encodeURIComponent(id)}`, true);
}
export function purchasePackage(packageId: string, key?: string): Promise<WalletView> {
  return post('/wallet/purchase', { packageId }, true, key);
}
export type ProMonths = 1 | 3 | 12;
/** Pays a Nhonga Pro plan from the wallet balance. */
export function subscribePro(
  key?: string,
  planCode: string = 'pro_loja',
  months: ProMonths = 1,
  immediateStart = false,
): Promise<WalletView> {
  return post('/wallet/pro', { planCode, months, immediateStart }, true, key);
}
export interface ProPlan {
  code: string;
  name: string;
  priceCents: number;
  durationDays: number;
  /** Active listings allowed; null = no limit. */
  listingLimit: number | null;
  /** Of which in Vehicles and Real estate; null = no limit. */
  restrictedLimit: number | null;
  monthlyBoosts: number;
  photoLimit: number;
  price3Cents: number;
  price12Cents: number;
}
export function getProPlans(): Promise<ProPlan[]> {
  return get('/subscriptions/plans');
}
export interface BoostPlan {
  code: string;
  name: string;
  kind: 'feature' | 'bump';
  priceCents: number;
  pointsCost: number;
  durationDays: number;
}
export interface BoostResult {
  wallet: WalletView;
  planName: string;
  endsAt: string | null;
}
export function getWalletPlans(): Promise<BoostPlan[]> {
  return get('/wallet/plans');
}
export function boostListing(
  productId: string,
  planCode: string,
  key?: string,
  immediateStart = false,
): Promise<BoostResult> {
  return post('/wallet/boost', { productId, planCode, immediateStart }, true, key);
}

// ── Push token registration (signed-in) ───────────────────────────
export function registerPushToken(token: string, platform: string): Promise<{ ok: boolean }> {
  return post('/notifications/push-token', { token, platform }, true);
}
export async function unregisterPushToken(token: string): Promise<void> {
  await post('/notifications/push-token/remove', { token }, true).catch(() => undefined);
}

// ── Saved searches (SMS/push alerts) ──────────────────────────────
export interface SavedSearch {
  id: string;
  label: string;
  href: string;
  createdAt: string;
  lastRunAt: string | null;
}
// Alerts belong to the signed-in account and go to its verified number; the
// API ignores any phone sent in the body (P0-02/SEC-09).
export function listSavedSearches(_phoneE164?: string): Promise<SavedSearch[]> {
  return get('/saved-searches', true);
}
export function createSavedSearch(input: {
  phone?: string;
  label: string;
  href: string;
  query: Record<string, unknown>;
}): Promise<{ id: string }> {
  const { label, href, query } = input;
  return post('/saved-searches', { label, href, query }, true);
}
export async function removeSavedSearch(id: string): Promise<void> {
  const token = await getToken();
  await fetch(`${API}/saved-searches/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: token ? { authorization: `Bearer ${token}` } : {},
  }).catch(() => undefined);
}
export function addFavorite(productId: string): Promise<{ ok: true }> {
  return post('/favorites', { productId }, true);
}
export async function removeFavorite(productId: string): Promise<void> {
  const token = await getToken();
  const headers: Record<string, string> = {};
  if (token) headers['authorization'] = `Bearer ${token}`;
  await fetch(`${API}/favorites/${encodeURIComponent(productId)}`, {
    method: 'DELETE',
    headers,
  }).catch(() => undefined);
}
/** Record an engagement event on a listing (contact / share). Best-effort. */
export function recordEvent(slug: string, type: 'contact' | 'share' | 'view'): void {
  void fetch(`${API}/catalog/products/${encodeURIComponent(slug)}/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type }),
  }).catch(() => {});
}

/** Send a crash report (OPS-06). Best-effort: never throws, never retries. */
export function sendCrashReport(report: {
  source: 'mobile';
  message: string;
  stack?: string;
  route?: string;
  release?: string;
  platform?: string;
}): void {
  void fetch(`${API}/client-errors`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(report),
  }).catch(() => {});
}

export function formatMZN(cents: number): string {
  const neg = cents < 0;
  const n = Math.abs(Math.round(cents));
  const int = Math.floor(n / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const dec = (n % 100).toString().padStart(2, '0');
  return `${neg ? '-' : ''}${int},${dec} MT`;
}

// ── Messages between buyers and sellers ───────────────────────────
export interface Conversation {
  id: string;
  /** The other person's name (the shop for a buyer, the buyer for a seller). */
  counterpart: string;
  productTitle: string | null;
  productSlug: string | null;
  lastMessage: string | null;
  lastMessageAt: string;
  unread: number;
  role: 'buyer' | 'seller';
}
export interface ThreadMessage {
  id: string;
  mine: boolean;
  body: string;
  createdAt: string;
  /** The team removed this message; `body` is empty. */
  removed?: boolean;
}
export type MessageReportReason = 'scam' | 'offensive' | 'spam' | 'other';
export interface Thread {
  counterpart: string;
  productTitle: string | null;
  messages: ThreadMessage[];
}
export function listConversations(): Promise<{ items: Conversation[]; unread: number }> {
  return get('/conversations', true);
}
export function startConversation(input: {
  vendorSlug: string;
  productSlug?: string;
  body: string;
}): Promise<{ id: string }> {
  return post('/conversations', input, true);
}
export function getThread(id: string): Promise<Thread> {
  return get(`/conversations/${encodeURIComponent(id)}`, true);
}
export function sendMessage(id: string, body: string): Promise<{ ok: true }> {
  return post(`/conversations/${encodeURIComponent(id)}/messages`, { body }, true);
}
/** Report a message the other side sent, for the team to look at (AUD-14). */
export function reportMessage(
  conversationId: string,
  messageId: string,
  reason: MessageReportReason,
): Promise<{ ok: true }> {
  return post(
    `/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/report`,
    { reason },
    true,
  );
}
// ── WhatsApp notice for new messages (MSG-WA) ─────────────────────
export interface NotificationPrefs {
  contact: boolean;
  review: boolean;
  /** WhatsApp notice when a message arrives. Opt-in. */
  whatsapp: boolean;
  /** False where the server cannot send WhatsApp notices: hide the offer. */
  whatsappAvailable: boolean;
}
export function notificationPrefs(): Promise<NotificationPrefs> {
  return get<NotificationPrefs>('/notifications/prefs', true);
}
/** Turn the WhatsApp notice on or off; the other choices stay as they are. */
export async function setWhatsappNotice(on: boolean): Promise<NotificationPrefs> {
  const cur = await notificationPrefs();
  const token = await getToken();
  const res = await fetch(`${API}/notifications/prefs`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ contact: cur.contact, review: cur.review, whatsapp: on }),
  });
  if (!res.ok) throw new Error(t('Não foi possível guardar. Tente de novo.'));
  return (await res.json()) as NotificationPrefs;
}

/** Block the other side of a conversation: no new messages either way. */
export function blockConversation(id: string): Promise<{ ok: true }> {
  return post(`/conversations/${encodeURIComponent(id)}/block`, {}, true);
}
export async function unblockConversation(id: string): Promise<void> {
  const token = await getToken();
  const res = await fetch(`${API}/conversations/${encodeURIComponent(id)}/block`, {
    method: 'DELETE',
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error(t('Não foi possível desbloquear agora.'));
}

// ── Editing one of my listings ────────────────────────────────────
export interface ListingEdit {
  title: string;
  category: string;
  description: string;
  priceCents: number;
  /** Kept photos as their stored URLs, new ones as data URLs. */
  photos: string[];
}
export async function updateListing(id: string, edit: ListingEdit): Promise<{ slug: string }> {
  const token = await getToken();
  const res = await fetch(`${API}/catalog/products/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      'accept-language': getLang(),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(edit),
  });
  const data = (await res.json().catch(() => ({}))) as { slug?: string; message?: string };
  if (!res.ok || !data.slug) {
    throw new Error(data.message ?? t('Não foi possível guardar as alterações. Tente de novo.'));
  }
  return { slug: data.slug };
}

// ---- "Vendedor verificado" (GROW-02) ------------------------------------------

export interface Verification {
  state: 'none' | 'requested' | 'verified' | 'declined';
  reason: string | null;
}
/** The selo state of the signed-in seller's shop, or null with no shop. */
export async function myVerification(): Promise<Verification | null> {
  const p = await get<{ shop: { verification: Verification } | null }>('/profile', true);
  return p.shop?.verification ?? null;
}
/** Ask the team to verify the shop; answers with the new state. */
export async function requestVerification(): Promise<Verification> {
  const shop = await post<{ verification: Verification }>('/profile/shop/verification', {}, true);
  return shop.verification;
}

// ---- Help with the price (GROW-06) --------------------------------------------

export interface PriceHint {
  count: number;
  lowCents: number;
  midCents: number;
  highCents: number;
}
/** What similar listings ask, or null when there are too few to say. */
export interface PriceCheck {
  verdict: 'very_low' | 'good' | 'normal' | 'high';
  count: number;
  lowCents: number;
  highCents: number;
}
/** This price beside the same phone elsewhere, or null (TRUST-02). */
export async function priceCheck(slug: string): Promise<PriceCheck | null> {
  const r = await get<{ check: PriceCheck | null }>(
    `/catalog/products/${encodeURIComponent(slug)}/price-check`,
  );
  return r.check;
}
export async function priceHint(category: string, title: string): Promise<PriceHint | null> {
  const qs = new URLSearchParams({ category, title });
  const r = await get<{ hint: PriceHint | null }>(`/catalog/price-hint?${qs.toString()}`);
  return r.hint;
}

// ── Compra Protegida (BUY-01) ─────────────────────────────────────

/** True where paying through Nhonga is on: the help text may then promise it. */
export async function protectionOn(): Promise<boolean> {
  const r = await get<{ info: object | null }>('/purchases/info');
  return r.info !== null;
}

/** Null while it is switched off. */
export async function getPurchaseOffer(slug: string): Promise<ListingOffer | null> {
  const r = await get<{ offer: ListingOffer | null }>(
    `/purchases/offer?product=${encodeURIComponent(slug)}`,
    true,
  );
  return r.offer;
}
export function switchPurchase(body: {
  product: string;
  enabled: boolean;
  shipSameCents?: number | null;
  shipOtherCents?: number | null;
}): Promise<{ enabled: boolean }> {
  return post('/purchases/switch', body, true);
}
export function listPurchases(): Promise<{ enabled: boolean; items: Purchase[] }> {
  return get('/purchases', true);
}
export function getPurchase(id: string): Promise<Purchase> {
  return get(`/purchases/${encodeURIComponent(id)}`, true);
}
export function createPurchase(body: {
  product: string;
  province: string;
  deliverTo: string;
  totalCents: number;
  receiver?: { name: string; phone: string };
}): Promise<Purchase> {
  return post('/purchases', body, true);
}
export function purchaseStep(id: string, step: string, body: object): Promise<Purchase> {
  return post(`/purchases/${encodeURIComponent(id)}/${step}`, body, true);
}
/** Proof photos are private: the picture request carries the session too. */
export async function purchasePhotoSource(
  id: string,
): Promise<(photoId: string) => { uri: string; headers: Record<string, string> }> {
  const token = await getToken();
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  return (photoId) => ({
    uri: `${API}/purchases/${encodeURIComponent(id)}/photos/${encodeURIComponent(photoId)}`,
    headers,
  });
}
