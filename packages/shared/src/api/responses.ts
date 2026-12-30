/**
 * Response shapes of the main API endpoints (OpenAPI), as Zod schemas. The API
 * services keep their TypeScript types; tests check both ways that they match
 * (compile-time assignability and runtime parsing of real responses), so the
 * contract cannot drift silently.
 */
import './zod-config.js';
import { z } from 'zod';

const iso = z.string().describe('ISO 8601');
const cents = z.number().int().describe('centavos (MZN)');

export const ImageOut = z.object({
  url: z.string(),
  width: z.number(),
  height: z.number(),
  lqip: z.string().optional(),
  alt: z.string().optional(),
});

export const VendorSummaryOut = z.object({
  id: z.string(),
  slug: z.string(),
  displayName: z.string(),
  isVerified: z.boolean(),
  isPro: z.boolean(),
  ratingAvg: z.number().nullable(),
  ratingCount: z.number().int(),
  // Always null since PRIV-01: numbers are only returned by POST /catalog/contacts.
  whatsapp: z.string().nullable(),
  phone: z.string().nullable(),
  /** Which channels the seller offers, without the digits (detail and shop only). */
  contact: z
    .object({ whatsapp: z.boolean(), phone: z.boolean(), hint: z.string().nullable() })
    .optional(),
  /** When the seller joined (ISO date). Listing detail only (UX-16). */
  memberSince: z.string().optional(),
});

/** The seller's numbers, returned only when someone asks to contact (PRIV-01). */
export const ContactOut = z.object({
  whatsapp: z.string().nullable(),
  phone: z.string().nullable(),
});

export const ProductListItemOut = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  priceCents: cents,
  compareAtCents: cents.optional(),
  discountPercent: z.number().nullable(),
  image: ImageOut.optional(),
  ratingAvg: z.number().nullable(),
  ratingCount: z.number().int(),
  inStock: z.boolean(),
  freeDelivery: z.boolean(),
  location: z.string().nullable(),
  postedAt: iso.nullable(),
  featured: z.boolean(),
  views: z.number().int(),
  bannerUrl: z.string().nullable(),
  category: z.object({ slug: z.string(), name: z.string() }),
  attributes: z.record(z.string(), z.string()),
  vendor: VendorSummaryOut,
});

export const ProductListOut = z.object({
  total: z.number().int(),
  items: z.array(ProductListItemOut),
  page: z.object({ cursor: z.string().nullable(), hasMore: z.boolean() }),
  correctedQuery: z.string().nullable().optional(),
  categoryCounts: z
    .array(z.object({ slug: z.string(), name: z.string(), count: z.number().int() }))
    .optional(),
});

export const AuthUserOut = z.object({
  id: z.string(),
  /** Null until an account opened with Google/Facebook confirms a number. */
  phoneE164: z.string().nullable(),
  displayName: z.string(),
  email: z.string().nullable(),
  phoneVerified: z.boolean(),
  /** Linked sign-in providers: "google", "facebook". */
  providers: z.array(z.string()),
});

export const SocialProvidersOut = z.object({ providers: z.array(z.enum(['google', 'facebook'])) });
export const SocialStartOut = z.object({
  url: z.string(),
  state: z.string(),
  nonce: z.string(),
  codeVerifier: z.string(),
});

export const OtpRequestOut = z.object({
  challengeId: z.string(),
  expiresInSeconds: z.number().int(),
  channel: z.enum(['whatsapp', 'sms']).describe('Por onde o código foi enviado'),
  autoRead: z
    .boolean()
    .optional()
    .describe('O SMS leva a marca da app Android, que o lê sem perguntar'),
  devCode: z.string().optional().describe('Só em ambientes de teste com SMS simulado'),
});

export const OtpChannelsOut = z.object({
  channels: z.array(z.enum(['whatsapp', 'sms'])),
});

export const SocialSessionOut = z.object({
  sessionToken: z.string(),
  expiresAt: z.string(),
  user: AuthUserOut,
  /** True when this sign-in opened a new account. */
  created: z.boolean(),
});

/** A one-time code the website hands to the mobile app (AUTH-13). */
export const AppHandoffOut = z.object({ handoffCode: z.string() });

export const SessionOut = z.object({
  sessionToken: z.string(),
  expiresAt: iso,
  user: AuthUserOut,
});

export const WalletOut = z.object({
  hasShop: z.boolean(),
  shopName: z.string().nullable(),
  balanceCents: cents,
  points: z.number().int(),
  isPro: z.boolean(),
  proUntil: iso.nullable(),
  aiUnlimitedUntil: iso.nullable(),
  proPlan: z.string().nullable(),
  boostCredits: z.number().int(),
  listingLimit: z.number().int().nullable(),
  restrictedLimit: z.number().int().nullable(),
  photoLimit: z.number().int(),
  transactions: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      amountCents: cents,
      points: z.number().int(),
      description: z.string(),
      createdAt: iso,
    }),
  ),
});

export const CheckoutOut = z.object({
  id: z.string(),
  status: z.enum(['pending', 'paid', 'failed', 'expired', 'review']),
  purpose: z.string(),
  amountCents: cents,
  method: z.string(),
  gateway: z.string(),
  checkoutUrl: z.string().nullable(),
  failureReason: z.string().nullable(),
  createdAt: iso,
  paidAt: iso.nullable(),
});

export const RefundOut = z.object({
  id: z.string(),
  status: z.string(),
  amountCents: cents,
  refundStatus: z.enum(['pending', 'refunded', 'failed']).nullable(),
  refundAmountCents: cents.nullable(),
  refundReason: z.string().nullable(),
  refundedAt: iso.nullable(),
  /** A person returns the money and then confirms it. */
  manual: z.boolean(),
});

export const ConversationListOut = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      counterpart: z.string(),
      productTitle: z.string().nullable(),
      productSlug: z.string().nullable(),
      lastMessage: z.string().nullable(),
      lastMessageAt: iso,
      unread: z.number().int(),
      role: z.enum(['buyer', 'seller']),
    }),
  ),
  unread: z.number().int(),
});

export const ThreadOut = z.object({
  counterpart: z.string(),
  productTitle: z.string().nullable(),
  messages: z.array(
    z.object({
      id: z.string(),
      mine: z.boolean(),
      body: z.string(),
      createdAt: iso,
      removed: z.boolean().optional(),
    }),
  ),
});

/** Team: messages reported by people or flagged by the scam rules (AUD-14). */
export const ReportedMessagesOut = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      conversationId: z.string(),
      body: z.string(),
      sender: z.string(),
      sentAt: iso,
      reports: z.number().int(),
      reasons: z.array(z.string()),
      notes: z.array(z.string()),
      at: iso,
      context: z.array(z.object({ fromSender: z.boolean(), body: z.string(), createdAt: iso })),
    }),
  ),
});

/** The seller's shop details, as the owner edits them (ACC-01). */
export const ShopProfileOut = z.object({
  slug: z.string(),
  displayName: z.string(),
  districtId: z.string().nullable(),
  districtName: z.string().nullable(),
  /** Digits with country code (2588…), or null. */
  whatsapp: z.string().nullable(),
  contactPhone: z.string().nullable(),
  showWhatsapp: z.boolean(),
  showPhone: z.boolean(),
  /** The "Vendedor verificado" selo (GROW-02): none, asked for, given, or
   *  declined with the team's reason. */
  verification: z.object({
    state: z.enum(['none', 'requested', 'verified', 'declined']),
    reason: z.string().nullable(),
  }),
});
export const ProfileOut = z.object({ user: AuthUserOut, shop: ShopProfileOut.nullable() });

const staffRole = z.enum(['admin', 'support', 'finance']);
export const StaffMemberOut = z.object({
  userId: z.string(),
  name: z.string().nullable(),
  phone: z.string().nullable(),
  role: staffRole,
  createdAt: iso,
  disabledAt: iso.nullable(),
  /** Whether they have an authenticator app confirmed (SEC-29). */
  secondFactor: z.boolean().optional(),
});
export const StaffListOut = z.object({ items: z.array(StaffMemberOut) });
export const VerificationRequestOut = z.object({
  slug: z.string(),
  displayName: z.string(),
  districtName: z.string().nullable(),
  ownerName: z.string().nullable(),
  ownerPhone: z.string().nullable(),
  activeListings: z.number(),
  requestedAt: iso,
  createdAt: iso,
});
export const PriceHintOut = z.object({
  hint: z
    .object({
      count: z.number(),
      lowCents: z.number(),
      midCents: z.number(),
      highCents: z.number(),
    })
    .nullable(),
});
export const ListingImportOut = z.object({
  created: z.number(),
  results: z.array(
    z.object({
      row: z.number(),
      ok: z.boolean(),
      slug: z.string().nullable(),
      error: z.string().nullable(),
    }),
  ),
});
export const FounderStatusOut = z.object({
  slots: z.number(),
  taken: z.number(),
  days: z.number(),
  endsAt: iso,
  open: z.boolean(),
  mine: z.number().nullable(),
  refusal: z.enum(['closed', 'full', 'already', 'no_listing']).nullable(),
});
export const VerificationListOut = z.object({ items: z.array(VerificationRequestOut) });
export const ShopStatusOut = z.object({ slug: z.string(), status: z.string() });
const secondFactor = z.enum(['off', 'pending', 'needed', 'ok']);
export const StaffMeOut = z.object({
  role: staffRole,
  /** SEC-29: the authenticator app, for this session. */
  secondFactor,
  /** Whether staff without one are kept out of the ops routes. */
  secondFactorRequired: z.boolean(),
});
/** Shown once, while setting up. */
export const StaffSecondFactorStartOut = z.object({ secret: z.string(), uri: z.string() });
export const StaffSecondFactorOut = z.object({ secondFactor });
export const StaffAuditOut = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      at: iso,
      actorKind: z.enum(['staff', 'token']),
      actorUserId: z.string().nullable(),
      actorRole: z.string().nullable(),
      action: z.string(),
      method: z.string(),
      path: z.string(),
      status: z.number().int(),
      ip: z.string().nullable(),
      requestId: z.string().nullable(),
      detail: z.unknown(),
    }),
  ),
});

export const IdOut = z.object({ id: z.string() });
// AI-09: 'pending_review' when the listing waits for the team before it shows.
export const ListingCreatedOut = z.object({
  id: z.string(),
  slug: z.string(),
  status: z.enum(['active', 'pending_review']).optional(),
});
export const OkOut = z.object({ ok: z.literal(true) });

/** Every response schema, by name (OpenAPI components). */
export const API_RESPONSES = {
  ProductListOut,
  ContactOut,
  AuthUserOut,
  SocialProvidersOut,
  SocialStartOut,
  SocialSessionOut,
  AppHandoffOut,
  OtpRequestOut,
  OtpChannelsOut,
  SessionOut,
  WalletOut,
  CheckoutOut,
  RefundOut,
  ConversationListOut,
  ThreadOut,
  ReportedMessagesOut,
  ShopProfileOut,
  ProfileOut,
  StaffMemberOut,
  StaffListOut,
  StaffMeOut,
  StaffSecondFactorStartOut,
  StaffSecondFactorOut,
  StaffAuditOut,
  IdOut,
  ListingCreatedOut,
  OkOut,
  VerificationRequestOut,
  VerificationListOut,
  ShopStatusOut,
  PriceHintOut,
  ListingImportOut,
  FounderStatusOut,
} as const;
