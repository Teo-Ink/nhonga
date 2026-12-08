import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db } from '../../db/types.js';

/**
 * How long each kind of record is kept, in days; 0 keeps it for ever (PRIV-01).
 *
 * The periods are the privacy policy's, so they are configuration, not code:
 *   RETAIN_OTP_DAYS       sign-in codes (phone number, code hash, IP)
 *   RETAIN_SESSION_DAYS   sessions that have already expired
 *   RETAIN_MESSAGES_DAYS  conversations, counted from their last message
 */
export interface RetentionPolicy {
  otpDays: number;
  sessionDays: number;
  messageDays: number;
}

/** The sign-in limits look back 24 hours; never purge inside that window. */
const MIN_OTP_DAYS = 2;

function days(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

export function retentionPolicy(env: NodeJS.ProcessEnv = process.env): RetentionPolicy {
  const otp = days(env['RETAIN_OTP_DAYS']);
  return {
    otpDays: otp === 0 ? 0 : Math.max(otp, MIN_OTP_DAYS),
    sessionDays: days(env['RETAIN_SESSION_DAYS']),
    messageDays: days(env['RETAIN_MESSAGES_DAYS']),
  };
}

export interface PurgeResult {
  otp: number;
  sessions: number;
  conversations: number;
}

/** Rows deleted per kind per run: a backlog is worked off over several runs
 *  instead of in one long transaction. */
export const PURGE_BATCH = 5000;

/**
 * Deletes what the privacy policy says is no longer kept (PRIV-01). Run by the
 * scheduled jobs task once a day. A period of 0 leaves that kind alone, and
 * nothing here touches accounts, listings, payments, complaints or the staff
 * audit log, whose periods are set by law or by the account's own life.
 */
@Injectable()
export class RetentionService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async purge(policy: RetentionPolicy = retentionPolicy()): Promise<PurgeResult> {
    return {
      otp: policy.otpDays > 0 ? await this.purgeOtp(policy.otpDays) : 0,
      sessions: policy.sessionDays > 0 ? await this.purgeSessions(policy.sessionDays) : 0,
      conversations: policy.messageDays > 0 ? await this.purgeConversations(policy.messageDays) : 0,
    };
  }

  private async count(query: ReturnType<typeof sql>): Promise<number> {
    const rows = (await this.db.execute(query)) as unknown as unknown[];
    return rows.length;
  }

  /** Sign-in codes: used or not, they are of no use once this old. That
   *  covers the one-time codes handed to the mobile app too (AUTH-13). */
  private async purgeOtp(olderThanDays: number): Promise<number> {
    const otp = await this.count(sql`
      delete from otp_challenge where id in (
        select id from otp_challenge
        where created_at < now() - make_interval(days => ${olderThanDays})
        limit ${PURGE_BATCH}
      ) returning id`);
    const handoff = await this.count(sql`
      delete from app_handoff where code_hash in (
        select code_hash from app_handoff
        where created_at < now() - make_interval(days => ${olderThanDays})
        limit ${PURGE_BATCH}
      ) returning code_hash`);
    return otp + handoff;
  }

  /** Sessions whose own expiry passed this long ago. Live sessions, and
   *  revoked ones still inside their lifetime (they catch a stolen token being
   *  replayed), are kept. */
  private purgeSessions(expiredForDays: number): Promise<number> {
    return this.count(sql`
      delete from refresh_token where id in (
        select id from refresh_token
        where expires_at < now() - make_interval(days => ${expiredForDays})
        limit ${PURGE_BATCH}
      ) returning id`);
  }

  /** Conversations nobody has written in for this long, with their messages. */
  private purgeConversations(idleForDays: number): Promise<number> {
    return this.count(sql`
      delete from conversation where id in (
        select id from conversation
        where coalesce(last_message_at, created_at) < now() - make_interval(days => ${idleForDays})
        limit ${PURGE_BATCH}
      ) returning id`);
  }
}
