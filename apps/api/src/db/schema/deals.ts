/**
 * AI-08: the Modo IA top 5 (appearance counting) and price offers.
 * Migration: drizzle/0041_ai_top_offers.sql.
 */
import { sql } from 'drizzle-orm';
import { bigint, index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { appUser } from './identity.js';
import { product } from './catalog.js';
import { vendor } from './vendors.js';

const now = sql`now()`;

/** One seller shown to one viewer in the Modo IA top 5, once per month. */
export const aiAppearance = pgTable(
  'ai_appearance',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendor.id, { onDelete: 'cascade' }),
    /** YYYY-MM, in Mozambique time. */
    month: text('month').notNull(),
    /** A hash of the signed-in user, or of the network address. */
    viewerKey: text('viewer_key').notNull(),
    productId: uuid('product_id').references(() => product.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('ai_appearance_vendor_month_viewer_key').on(t.vendorId, t.month, t.viewerKey),
    index('ai_appearance_product_idx').on(t.productId),
  ],
);

export type OfferStatus = 'pending' | 'accepted' | 'countered' | 'declined';

/** A buyer's price proposal and the seller's answer. */
export const priceOffer = pgTable(
  'price_offer',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => product.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendor.id, { onDelete: 'cascade' }),
    buyerUserId: uuid('buyer_user_id')
      .notNull()
      .references(() => appUser.id, { onDelete: 'cascade' }),
    offerCents: bigint('offer_cents', { mode: 'number' }).notNull(),
    /** The listing price when the offer was made. */
    listPriceCents: bigint('list_price_cents', { mode: 'number' }).notNull(),
    /** The seller's own price for this buyer, when they answered with one. */
    counterCents: bigint('counter_cents', { mode: 'number' }),
    note: text('note'),
    status: text('status').$type<OfferStatus>().notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    /** Until when the agreed price is shown to this buyer. */
    privateUntil: timestamp('private_until', { withTimezone: true }),
  },
  (t) => [
    index('price_offer_vendor_idx').on(t.vendorId, t.createdAt),
    index('price_offer_buyer_idx').on(t.buyerUserId, t.createdAt),
  ],
);
