/**
 * In-app messaging (I): a conversation is between a buyer (app user) and a
 * seller (vendor, reachable by any of its owners), optionally about a listing.
 * Contact-first stays — WhatsApp/phone remain — this just adds an on-platform
 * thread so buyers without WhatsApp can reach a seller.
 */
import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { appUser } from './identity.js';
import { vendor } from './vendors.js';
import { product } from './catalog.js';

const now = sql`now()`;

export const conversation = pgTable(
  'conversation',
  {
    id: uuid('id').primaryKey(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendor.id, { onDelete: 'cascade' }),
    buyerUserId: uuid('buyer_user_id')
      .notNull()
      .references(() => appUser.id, { onDelete: 'cascade' }),
    productId: uuid('product_id').references(() => product.id, { onDelete: 'set null' }),
    /** Listing title snapshot, so the thread still reads after the ad is gone. */
    productTitle: text('product_title'),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }).notNull().default(now),
    buyerLastReadAt: timestamp('buyer_last_read_at', { withTimezone: true }),
    sellerLastReadAt: timestamp('seller_last_read_at', { withTimezone: true }),
    /** Last WhatsApp notice sent to each side (MSG-WA): at most one an hour. */
    buyerWaAt: timestamp('buyer_wa_at', { withTimezone: true }),
    sellerWaAt: timestamp('seller_wa_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    index('conversation_buyer_idx').on(t.buyerUserId),
    index('conversation_vendor_idx').on(t.vendorId),
    index('conversation_product_idx').on(t.productId),
  ],
);

export const message = pgTable(
  'message',
  {
    id: uuid('id').primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversation.id, { onDelete: 'cascade' }),
    senderUserId: uuid('sender_user_id')
      .notNull()
      .references(() => appUser.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    /** Set when the team removes the message (AUD-14); the text stays for the record. */
    removedAt: timestamp('removed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    index('message_conversation_idx').on(t.conversationId, t.createdAt),
    index('message_sender_idx').on(t.senderUserId),
  ],
);

/**
 * Reports on messages (AUD-14, migration 0038). A participant reports a
 * message from the other side, or the scam rules flag it on sending
 * (reporterUserId null, reason "auto_*"). The team reads only what was
 * reported or flagged.
 */
export const messageReport = pgTable(
  'message_report',
  {
    id: uuid('id').primaryKey(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => message.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversation.id, { onDelete: 'cascade' }),
    reporterUserId: uuid('reporter_user_id').references(() => appUser.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull(),
    note: text('note'),
    status: text('status').notNull().default('open'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    index('message_report_status_idx').on(t.status),
    index('message_report_message_idx').on(t.messageId),
    index('message_report_conversation_idx').on(t.conversationId),
    index('message_report_reporter_idx').on(t.reporterUserId),
    uniqueIndex('message_report_once_key')
      .on(t.messageId, t.reporterUserId)
      .where(sql`${t.reporterUserId} is not null`),
    uniqueIndex('message_report_auto_key')
      .on(t.messageId)
      .where(sql`${t.reporterUserId} is null`),
    check(
      'message_report_reason_check',
      sql`${t.reason} in ('scam','offensive','spam','other','auto_advance','auto_code','auto_reversal','auto_link')`,
    ),
    check('message_report_status_check', sql`${t.status} in ('open','reviewed','dismissed')`),
  ],
);

/**
 * Blocks (P0-18, migration 0021). A buyer blocks a shop, or a member of a shop
 * blocks a buyer. A block stops new conversations and messages both ways and
 * hides the conversation from the person who blocked.
 */
export const userBlock = pgTable(
  'user_block',
  {
    id: uuid('id').primaryKey(),
    blockerUserId: uuid('blocker_user_id')
      .notNull()
      .references(() => appUser.id, { onDelete: 'cascade' }),
    blockedVendorId: uuid('blocked_vendor_id').references(() => vendor.id, { onDelete: 'cascade' }),
    blockedUserId: uuid('blocked_user_id').references(() => appUser.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  },
  (t) => [
    uniqueIndex('user_block_vendor_key')
      .on(t.blockerUserId, t.blockedVendorId)
      .where(sql`${t.blockedVendorId} is not null`),
    uniqueIndex('user_block_user_key')
      .on(t.blockerUserId, t.blockedUserId)
      .where(sql`${t.blockedUserId} is not null`),
    index('user_block_blocked_user_idx').on(t.blockedUserId),
    index('user_block_blocked_vendor_idx').on(t.blockedVendorId),
    check(
      'user_block_one_target_check',
      sql`(${t.blockedVendorId} is null) <> (${t.blockedUserId} is null)`,
    ),
  ],
);
