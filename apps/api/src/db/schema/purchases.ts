/**
 * BUY-01: Compra Protegida. The money is held by the payment partner until the
 * buyer has the product. Migration: drizzle/0045_protected_purchase.sql.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { appUser } from './identity.js';
import { product } from './catalog.js';
import { vendor } from './vendors.js';

export type PurchaseStatus =
  | 'awaiting_payment'
  | 'paid'
  | 'shipped'
  | 'delivered'
  | 'disputed'
  | 'completed'
  | 'refunded'
  | 'cancelled';

export interface SoldListing {
  readonly category: string;
  readonly description: string;
  readonly attributes: Record<string, string>;
  readonly photos: readonly string[];
}

const at = (name: string) => timestamp(name, { withTimezone: true });

export const protectedPurchase = pgTable(
  'protected_purchase',
  {
    id: uuid('id').primaryKey(),
    reference: text('reference').notNull().unique(),
    productId: uuid('product_id').references(() => product.id, { onDelete: 'set null' }),
    productTitle: text('product_title').notNull(),
    productSlug: text('product_slug').notNull(),
    /** What the listing said when it was bought (AUD-76). Null before that existed. */
    listing: jsonb('listing').$type<SoldListing>(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendor.id),
    buyerUserId: uuid('buyer_user_id')
      .notNull()
      .references(() => appUser.id),
    priceCents: bigint('price_cents', { mode: 'number' }).notNull(),
    /** Carrier fee paid by the buyer; no commission on it. */
    shippingCents: bigint('shipping_cents', { mode: 'number' }).notNull().default(0),
    commissionCents: bigint('commission_cents', { mode: 'number' }).notNull(),
    refundCents: bigint('refund_cents', { mode: 'number' }),
    payoutCents: bigint('payout_cents', { mode: 'number' }),
    keptCents: bigint('kept_cents', { mode: 'number' }),
    simulated: boolean('simulated').notNull(),
    status: text('status').$type<PurchaseStatus>().notNull(),
    deliverProvince: text('deliver_province').notNull(),
    otherProvince: boolean('other_province').notNull(),
    deliverTo: text('deliver_to').notNull(),
    receiverName: text('receiver_name'),
    receiverPhone: text('receiver_phone'),
    receiveToken: text('receive_token').notNull().unique(),
    receivedBy: text('received_by'),
    deliveryCode: text('delivery_code').notNull(),
    codeAttempts: integer('code_attempts').notNull().default(0),
    shipNote: text('ship_note'),
    shipBy: at('ship_by'),
    releaseAt: at('release_at'),
    paidAt: at('paid_at'),
    shippedAt: at('shipped_at'),
    deliveredAt: at('delivered_at'),
    disputedAt: at('disputed_at'),
    disputeReason: text('dispute_reason'),
    disputeText: text('dispute_text'),
    sellerAnswer: text('seller_answer'),
    sellerAnsweredAt: at('seller_answered_at'),
    /** BUY-02: the team asked for the product back; the seller has it again. */
    returnRequestedAt: at('return_requested_at'),
    returnedAt: at('returned_at'),
    /** AUD-78: by when the next step of the return is due, and the buyer's proof. */
    returnDueAt: at('return_due_at'),
    returnSentAt: at('return_sent_at'),
    returnNote: text('return_note'),
    returnAlertedAt: at('return_alerted_at'),
    decisionNote: text('decision_note'),
    decidedBy: uuid('decided_by'),
    closedAt: at('closed_at'),
    createdAt: at('created_at')
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index('protected_purchase_buyer_idx').on(t.buyerUserId, t.createdAt),
    index('protected_purchase_vendor_idx').on(t.vendorId, t.createdAt),
    index('protected_purchase_product_idx').on(t.productId),
  ],
);

export type PhotoStep = 'sent' | 'received' | 'dispute' | 'answer' | 'return';

/** Proof photos: private, unlike media_asset (listing photos). */
export const purchasePhoto = pgTable(
  'purchase_photo',
  {
    id: uuid('id').primaryKey(),
    purchaseId: uuid('purchase_id')
      .notNull()
      .references(() => protectedPurchase.id, { onDelete: 'cascade' }),
    step: text('step').$type<PhotoStep>().notNull(),
    contentType: text('content_type').notNull(),
    dataBase64: text('data_base64').notNull(),
    createdAt: at('created_at')
      .notNull()
      .default(sql`now()`),
  },
  (t) => [index('purchase_photo_purchase_idx').on(t.purchaseId, t.createdAt)],
);

export type LedgerKind = 'held' | 'refund' | 'payout' | 'commission';

/**
 * AUD-81: the money of every protected purchase, one line per movement, only
 * ever added to (a trigger refuses changes and removals). `held` comes in when
 * the buyer pays; `refund`, `payout` and `commission` go out when the purchase
 * ends, as negative amounts. A purchase that is still open sums to what is
 * held; one that ended sums to zero. One line of each kind per purchase: the
 * same money cannot be released or refunded twice.
 * Migration: drizzle/0053_purchase_ledger.sql.
 */
export const purchaseLedger = pgTable(
  'purchase_ledger',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    purchaseId: uuid('purchase_id')
      .notNull()
      .references(() => protectedPurchase.id),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendor.id),
    kind: text('kind').$type<LedgerKind>().notNull(),
    /** Positive in, negative out. */
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    simulated: boolean('simulated').notNull(),
    createdAt: at('created_at')
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    uniqueIndex('purchase_ledger_once_key').on(t.purchaseId, t.kind),
    index('purchase_ledger_vendor_idx').on(t.vendorId),
  ],
);
