/**
 * Request bodies of the public API (P2-01), written once and used by the API
 * (validation, OpenAPI) and available to the web and the app.
 *
 * The schemas check shape, types and sane sizes. Business rules (a known
 * category, enough balance, a valid top-up amount) stay in the services,
 * which word their errors for the person using the site.
 *
 * Unknown fields are dropped, not rejected, so an older client sending an extra
 * field keeps working.
 */
import './zod-config.js';
import { z } from 'zod';

const text = (max: number) => z.string().trim().max(max);
const required = (max: number) => z.string().trim().min(1).max(max);
/** Accepts 1500 or "1500" (forms send strings); integers only. */
const int = z.coerce.number().int().finite();
const id = required(64);
const slug = required(160);
const dataUrlImage = z
  .string()
  .max(12_000_000)
  .regex(/^data:image\/(jpeg|png|webp);base64,/, 'deve ser uma imagem JPEG, PNG ou WebP');
const paymentMethod = required(32);

// ── Auth ──────────────────────────────────────────────────────────────────────
export const OtpRequest = z.object({
  phone: required(32),
  /** How to receive the code; omitted = the environment's first choice. */
  channel: z.enum(['whatsapp', 'sms']).optional(),
  /** What fills the code in by itself (AUTH-15): the website, or the Android app. */
  web: z.boolean().optional(),
  appHash: z
    .string()
    .regex(/^[A-Za-z0-9+/]{11}$/)
    .optional(),
});
export const OtpVerify = z.object({
  challengeId: id,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'o código tem 6 dígitos'),
  referralCode: text(32).optional(),
  /** The box ticked at sign-in: data may be handled outside Mozambique (LEGAL-01). */
  transferConsent: z.literal(true).optional(),
});
/** Record a consent after signing in (accounts opened with Google or Facebook). */
export const ConsentIn = z.object({ transfer: z.literal(true) });

// ── Catalogue ─────────────────────────────────────────────────────────────────
export const ListingInput = z.object({
  title: required(140),
  category: required(64),
  description: text(4000).optional(),
  priceCents: int.min(0).max(100_000_000_000),
  stock: int.min(0).max(100_000).optional(),
  // New photos are data URLs; photos kept on edit are their existing URLs.
  photos: z
    .array(
      dataUrlImage.or(
        z
          .string()
          .max(2000)
          .regex(/^(\/api\/media\/|https:\/\/)/),
      ),
    )
    // The plan decides how many are accepted (8 free, up to 20 on Pro Stand).
    .max(20)
    .optional(),
  shopName: text(80).optional(),
  /** Where the item is (a district id). Omitted = the seller's own district. */
  districtId: z.string().uuid().optional(),
  /** Category fields plus "Estado" and "Negociável": label → short text. */
  attributes: z.record(z.string().max(40), z.string().max(120)).optional(),
});
/** A shop's catalogue in one go (GROW-07): rows from a spreadsheet, no
 *  photos (added afterwards, listing by listing). */
export const ListingImport = z.object({
  rows: z
    .array(
      ListingInput.pick({
        title: true,
        category: true,
        description: true,
        priceCents: true,
        districtId: true,
        attributes: true,
      }),
    )
    .min(1)
    .max(100),
});
// ── Profile (ACC-01) ─────────────────────────────────────────────────────────
/** A person's own details. A field left out is left as it is. */
export const ProfileUpdate = z.object({
  displayName: required(60).optional(),
  /** Empty removes the address. */
  email: text(120).optional(),
});
/** The seller's shop as buyers see it. A field left out is left as it is. */
export const ShopProfileUpdate = z.object({
  displayName: required(80).optional(),
  districtId: id.optional(),
  /** Empty removes the number. Any common way of writing a Mozambican number. */
  whatsapp: text(24).optional(),
  contactPhone: text(24).optional(),
  showWhatsapp: z.boolean().optional(),
  showPhone: z.boolean().optional(),
});

export const ListingStatus = z.object({ status: z.enum(['active', 'sold', 'archived']) });
export const ListingEvent = z.object({ type: z.enum(['view', 'contact', 'share']) });
export const ListingReport = z.object({
  reason: z.enum(['fraud', 'prohibited', 'spam', 'wrong_category', 'offensive', 'other']),
  note: text(1000).optional(),
});

/** Ask for a seller's number (PRIV-01): by listing or by shop. */
export const ContactReveal = z
  .object({ productSlug: slug.optional(), vendorSlug: slug.optional() })
  .refine((v) => Boolean(v.productSlug) !== Boolean(v.vendorSlug), {
    message: 'indique productSlug ou vendorSlug',
  });

/** A formal complaint to the platform (LEG-02). */
export const COMPLAINT_SUBJECTS = [
  'payment',
  'listing',
  'account',
  'privacy',
  'advertising',
  'other',
] as const;
/** Completing a Google/Facebook sign-in (AUTH-10): the one-time code the
 *  provider returned, plus the values issued by /auth/social/:provider/start. */
export const SocialComplete = z.object({
  code: z.string().min(1).max(2048),
  nonce: z.string().min(16).max(128),
  codeVerifier: z.string().min(16).max(128),
  referralCode: z.string().max(32).optional(),
});
export type SocialComplete = z.infer<typeof SocialComplete>;

/**
 * A Google/Facebook sign-in started in the mobile app (AUTH-13). The app sends
 * base64url(SHA-256(verifier)); only the holder of the verifier can later swap
 * the hand-off code for a session.
 */
const pkceValue = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const SocialCompleteApp = SocialComplete.extend({ appChallenge: pkceValue });
export type SocialCompleteApp = z.infer<typeof SocialCompleteApp>;
export const AppHandoffExchange = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  verifier: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/),
});
export type AppHandoffExchange = z.infer<typeof AppHandoffExchange>;

/** A crash or unhandled error seen by the site or the app (OPS-06). Only
 *  technical fields; the server never stores who sent it. */
export const ClientErrorReport = z.object({
  source: z.enum(['web', 'web-server', 'mobile']),
  message: z.string().trim().min(1).max(500),
  stack: z.string().max(4000).optional(),
  /** Screen or path where it happened, without query string. */
  route: z.string().max(200).optional(),
  release: z.string().max(64).optional(),
  /** e.g. "android 14", "Chrome 131". */
  platform: z.string().max(64).optional(),
});
export type ClientErrorReport = z.infer<typeof ClientErrorReport>;

export const ComplaintCreate = z.object({
  name: required(120),
  contact: required(160),
  subject: z.enum(COMPLAINT_SUBJECTS),
  body: z.string().trim().min(10).max(4000),
});
export const ComplaintResolve = z.object({
  status: z.enum(['answered', 'closed']),
  resolution: required(4000),
});

// ── Messaging, favourites, reviews, alerts ───────────────────────────────────
export const ConversationStart = z.object({
  vendorSlug: slug,
  productSlug: slug.optional(),
  body: required(2000),
});
export const MessageSend = z.object({ body: required(2000) });
/** Report a message the other side sent (AUD-14). */
export const MessageReport = z.object({
  reason: z.enum(['scam', 'offensive', 'spam', 'other']),
  note: text(1000).optional(),
});
export const FavoriteAdd = z.object({ productId: id });
export const ReviewCreate = z.object({
  rating: int.min(1).max(5),
  comment: text(1000).optional(),
  productSlug: slug.optional(),
});
export const SavedSearchCreate = z.object({
  label: required(120),
  href: required(500).startsWith('/'),
  query: z.record(z.string(), z.unknown()).optional(),
});

// ── Notifications ─────────────────────────────────────────────────────────────
export const PushTokenAdd = z.object({
  token: required(512),
  platform: z.enum(['android', 'ios', 'web', 'unknown']).optional(),
});
export const PushTokenRemove = z.object({ token: required(512) });
export const NotificationPrefs = z.object({
  contact: z.boolean().optional(),
  review: z.boolean().optional(),
  /** WhatsApp notice for new messages (MSG-WA). Opt-in. */
  whatsapp: z.boolean().optional(),
});

// ── Money ─────────────────────────────────────────────────────────────────────
/**
 * Where the payer comes back after the provider's page: the website (default)
 * or the mobile app, which has no website session and needs a page that hands
 * back to it.
 */
const returnTo = z.enum(['web', 'app']).optional();
export const CheckoutTopup = z.object({
  amountCents: int.positive(),
  method: paymentMethod,
  returnTo,
});
export const CheckoutPackage = z.object({ packageId: id, method: paymentMethod, returnTo });
export const CheckoutMockDecide = z.object({ outcome: z.enum(['paid', 'failed']).optional() });
export const CheckoutRefund = z.object({ reason: required(500) });
/** What happened to a refund a person made in the gateway's dashboard. */
export const CheckoutRefundConfirm = z.object({ outcome: z.enum(['returned', 'not_returned']) });
/** Make an existing account staff, or change its role (SEC-02). */
export const StaffGrant = z.object({
  phone: required(20),
  role: z.enum(['admin', 'support', 'finance']),
});
/** The six digits from the authenticator app (SEC-29). */
export const StaffSecondFactorCode = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{3}\s?\d{3}$/, 'o código tem 6 algarismos'),
});
/** Staff decision on a seller's verification request (GROW-02). A decline
 *  carries the reason the seller will read. */
export const VerificationDecision = z
  .object({ approve: z.boolean(), reason: z.string().trim().max(500).optional() })
  .refine((v) => v.approve || (v.reason ?? '').length >= 5, {
    message: 'Diga ao vendedor porque não foi aprovado.',
    path: ['reason'],
  });
/** Staff take a seller off Nhonga; the reason stays on the record (AUD-62). */
export const ShopSuspend = z.object({
  reason: z.string().trim().min(5, 'Escreva o motivo.').max(500),
});
/** `immediateStart`: the buyer asks for the service to start now and so gives up
 *  the 7-day cooling-off period. The API refuses a paid service without it. */
export const WalletBoost = z.object({
  productId: id,
  planCode: required(32),
  immediateStart: z.boolean().optional(),
});
/** Subscribe to a Nhonga Pro plan; an empty body means one month of Pro Loja. */
export const WalletPro = z
  .object({
    planCode: z.enum(['pro_basico', 'pro_loja', 'pro_stand']).optional(),
    months: z.union([z.literal(1), z.literal(3), z.literal(12)]).optional(),
    immediateStart: z.boolean().optional(),
  })
  .default({});
export const WalletTopup = z.object({ amountCents: int.positive() });
export const WalletPurchase = z.object({ packageId: id });
export const AdBooking = z.object({
  advertiserName: required(80),
  advertiserContact: text(120).optional(),
  imageUrl: required(2000),
  clickUrl: z.string().trim().url().max(2000),
  headline: text(120).optional(),
  placement: required(32),
  categorySlug: slug.optional(),
  days: int.min(1).max(90),
  paymentMethod,
});

/** GTM-07: a campaign the team sold (agreed price, its own dates). */
export const AdCampaignCreate = z.object({
  advertiserName: required(80),
  advertiserContact: text(120).optional(),
  /** An https address, or the picture itself as a data: URL (JPEG, PNG, WebP). */
  imageUrl: required(4_100_000),
  clickUrl: z.string().trim().url().max(2000),
  headline: text(120).optional(),
  placement: required(32),
  categorySlug: slug.optional(),
  /** ISO 8601 date-times, e.g. 2027-01-01T00:00:00+02:00. */
  startsAt: required(40),
  endsAt: required(40),
  /** The agreed total for the whole campaign, in meticais (without VAT). */
  priceMt: z.number().min(0).max(100_000_000),
  invoiceRef: text(60).optional(),
});

// ── Banners ───────────────────────────────────────────────────────────────────
export const BannerGenerate = z.object({
  productId: id,
  ratio: text(16).optional(),
  preset: text(32).optional(),
  prompt: text(500).optional(),
  /** 'ai' asks for a generated background; anything else uses the photo. */
  background: text(16).optional(),
});
export const BannerEdit = z.object({
  bannerId: id,
  headline: text(80).optional(),
  subheadline: text(120).optional(),
  cta: text(40).optional(),
  preset: text(32).optional(),
});
export const BannerApply = z.object({ bannerId: id });
export const BannerUnapply = z.object({ productId: id });

// ── Assistant (AI) ────────────────────────────────────────────────────────────
export const AssistantChat = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: required(4000) }))
    .min(1)
    .max(20),
});
export const AssistantListing = z.object({
  category: text(64).optional(),
  details: text(2000).optional(),
});
export const AssistantListingPhoto = z.object({
  image: z.string().min(1).max(12_000_000),
  mediaType: text(32).optional(),
  notes: text(1000).optional(),
});
export const AssistantSearchQuery = z.object({
  text: text(500).optional(),
  image: z.string().max(12_000_000).optional(),
  mediaType: text(32).optional(),
});

// ── Modo IA top and price offers (AI-08) ────────────
export const AiTopIn = z.object({ text: required(500) });
const cents = z.coerce.number().int().positive().max(100_000_000_000);
export const OffersCreate = z.object({
  items: z
    .array(z.object({ productId: id, offerCents: cents, note: text(300).optional() }))
    .min(1)
    .max(5),
});
export const OfferRespond = z.object({
  action: z.enum(['accept', 'decline', 'counter']),
  counterCents: cents.optional(),
});
export const WalletAiVisibility = z
  .object({
    months: z.union([z.literal(1), z.literal(3), z.literal(12)]).optional(),
    immediateStart: z.boolean().optional(),
  })
  .default({});

// ── Compra Protegida (BUY-01) ────────────────────────────────────────────────
/** Carrier fee: 0 = included in the price, null = the seller does not send there. */
const shipFee = z.number().int().min(0).max(1_000_000).nullable();
export const PurchaseSwitch = z.object({
  product: required(200),
  enabled: z.boolean(),
  shipSameCents: shipFee.optional(),
  shipOtherCents: shipFee.optional(),
});
/** Turn it on for every listing of the shop that can have it (BUY-05). */
export const PurchaseSwitchAll = z.object({
  shipSameCents: z.number().int().min(0).max(1_000_000),
  shipOtherCents: shipFee.optional(),
});
export const PurchaseCreate = z.object({
  product: required(200),
  province: required(16),
  /** Where the buyer wants it, in their own words. */
  deliverTo: z.string().trim().min(5, 'diga onde quer receber').max(300),
  /** Someone else receives it, for example a relative in another province. */
  receiver: z
    .object({
      name: z.string().trim().min(2, 'diga quem vai receber').max(80),
      phone: required(20),
    })
    .optional(),
  /** Price plus delivery, as shown to the buyer; refused when it changed. */
  totalCents: cents,
});
/** Proof photos, seen only by the two sides, the receiver and the team. */
const proofs = z.array(dataUrlImage).max(4, 'no máximo 4 fotografias');
const someProof = proofs.min(1, 'junte pelo menos uma fotografia');
export const PurchaseShip = z.object({ note: text(300).optional(), photos: someProof });
export const PurchaseReceive = z.object({
  name: z.string().trim().min(2, 'diga o seu nome').max(80),
  photos: someProof,
});
export const PurchaseCode = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'o código tem 6 dígitos'),
  photos: proofs.optional(),
});
export const PurchaseDispute = z.object({
  reason: z.enum(['not_received', 'different', 'broken', 'fake', 'missing', 'size']),
  text: z.string().trim().min(10, 'conte o que aconteceu').max(2000),
  photos: proofs.optional(),
});
export const PurchaseAnswer = z.object({
  text: z.string().trim().min(10, 'conte a sua versão').max(2000),
  photos: proofs.optional(),
});
/** AUD-78: the buyer shows the product was handed to the carrier. */
export const PurchaseReturnSent = z.object({
  note: z.string().trim().max(300).optional(),
  photos: proofs.min(1, 'junte uma foto da entrega ao portador'),
});
export const PurchaseDecision = z.object({
  /** Back to the buyer; the rest goes to the seller, less the commission. */
  refundCents: int.min(0).max(100_000_000),
  note: z.string().trim().min(10, 'explique a decisão').max(2000),
});

/** Every body schema, by name (used to build the OpenAPI document). */
export const API_BODIES = {
  OtpRequest,
  OtpVerify,
  ConsentIn,
  SocialComplete,
  SocialCompleteApp,
  AppHandoffExchange,
  ListingInput,
  ListingImport,
  ListingStatus,
  ListingEvent,
  ListingReport,
  ContactReveal,
  ProfileUpdate,
  ShopProfileUpdate,
  VerificationDecision,
  ShopSuspend,
  ClientErrorReport,
  ComplaintCreate,
  ComplaintResolve,
  ConversationStart,
  MessageSend,
  MessageReport,
  FavoriteAdd,
  ReviewCreate,
  SavedSearchCreate,
  PushTokenAdd,
  PushTokenRemove,
  NotificationPrefs,
  CheckoutTopup,
  CheckoutPackage,
  CheckoutMockDecide,
  CheckoutRefund,
  CheckoutRefundConfirm,
  StaffGrant,
  StaffSecondFactorCode,
  WalletBoost,
  WalletPro,
  WalletTopup,
  WalletPurchase,
  AdBooking,
  AdCampaignCreate,
  BannerGenerate,
  BannerEdit,
  BannerApply,
  BannerUnapply,
  AssistantChat,
  AssistantListing,
  AssistantListingPhoto,
  AssistantSearchQuery,
  AiTopIn,
  OffersCreate,
  OfferRespond,
  WalletAiVisibility,
  PurchaseSwitch,
  PurchaseSwitchAll,
  PurchaseCreate,
  PurchaseShip,
  PurchaseReceive,
  PurchaseCode,
  PurchaseDispute,
  PurchaseAnswer,
  PurchaseReturnSent,
  PurchaseDecision,
} as const;
export type ApiBodyName = keyof typeof API_BODIES;
