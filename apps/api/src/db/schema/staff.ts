/**
 * Staff accounts and the staff audit log (SEC-02).
 *
 * A staff member is an ordinary account with a row in `staff_member`. Every
 * call to an ops route that is let in leaves one row in `staff_audit_log`,
 * which the application only ever inserts into.
 */

import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { appUser } from './identity.js';

const now = sql`now()`;

export const staffMember = pgTable(
  'staff_member',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => appUser.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
    /** Who granted it; null when it was the bootstrap token. */
    createdBy: uuid('created_by').references(() => appUser.id, { onDelete: 'set null' }),
    /** Set when access is taken away; the row stays for the audit log. */
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
  },
  (table) => [
    check('staff_member_role_check', sql`${table.role} in ('admin','support','finance')`),
  ],
);

export const staffAuditLog = pgTable(
  'staff_audit_log',
  {
    id: uuid('id').primaryKey(),
    at: timestamp('at', { withTimezone: true }).notNull().default(now),
    actorKind: text('actor_kind').notNull(),
    actorUserId: uuid('actor_user_id').references(() => appUser.id, { onDelete: 'set null' }),
    actorRole: text('actor_role'),
    action: text('action').notNull(),
    method: text('method').notNull(),
    path: text('path').notNull(),
    status: integer('status').notNull(),
    ip: text('ip'),
    requestId: text('request_id'),
    detail: jsonb('detail'),
  },
  (table) => [
    index('staff_audit_log_at_idx').on(table.at.desc()),
    index('staff_audit_log_actor_idx').on(table.actorUserId, table.at.desc()),
    check('staff_audit_log_actor_kind_check', sql`${table.actorKind} in ('staff','token')`),
  ],
);

/** SEC-29: a staff member's authenticator app. No route returns `secret`. */
export const staffSecondFactor = pgTable('staff_second_factor', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => staffMember.userId, { onDelete: 'cascade' }),
  secret: text('secret').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(now),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  lastStep: bigint('last_step', { mode: 'number' }).notNull().default(0),
  failed: integer('failed').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
});

/** Sessions that showed the code, and until when. */
export const staffSessionCheck = pgTable(
  'staff_session_check',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => staffMember.userId, { onDelete: 'cascade' }),
    verifiedUntil: timestamp('verified_until', { withTimezone: true }).notNull(),
  },
  (table) => [index('staff_session_check_user_idx').on(table.userId)],
);
