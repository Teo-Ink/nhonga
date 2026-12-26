/** AI-09: the team's moderation queue. Migration: drizzle/0042_ai_moderation.sql. */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { product } from './catalog.js';
import { vendor } from './vendors.js';

export type CaseKind = 'listing' | 'report' | 'message' | 'complaint';
export type CaseStatus = 'open' | 'approved' | 'removed' | 'dismissed';

export const moderationCase = pgTable(
  'moderation_case',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').$type<CaseKind>().notNull(),
    productId: uuid('product_id').references(() => product.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id').references(() => vendor.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id'),
    complaintReference: text('complaint_reference'),
    risk: integer('risk').notNull().default(0),
    verdict: text('verdict').$type<'allow' | 'review' | 'block'>().notNull().default('review'),
    reasons: text('reasons')
      .array()
      .notNull()
      .default(sql`'{}'`),
    suggestion: text('suggestion'),
    draftReply: text('draft_reply'),
    action: text('action'),
    aiUsed: boolean('ai_used').notNull().default(false),
    status: text('status').$type<CaseStatus>().notNull().default('open'),
    decidedBy: text('decided_by'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .default(sql`now()`),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index('moderation_case_product_idx').on(t.productId),
    index('moderation_case_vendor_idx').on(t.vendorId),
  ],
);
