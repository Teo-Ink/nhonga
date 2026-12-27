import { randomUUID } from 'node:crypto';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import { referral } from '../../db/schema/referrals.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import { walletTransaction } from '../../db/schema/wallet.js';
import type { Db } from '../../db/types.js';

// "Convide e ganhe" (GROW-08).
//
// A friend who signs up through an invite link is recorded as 'joined'. When
// that friend publishes their first listing, the inviter's shop gets one free
// 7-day highlight. Rewarding a published listing, not a sign-up, means a
// reward needs a real seller with a confirmed number behind it. If the
// inviter has no shop yet, the reward waits ('earned') and is given when
// their shop is created. At most MONTHLY_CAP rewards per inviter in 30 days.

export const MONTHLY_CAP = 20;

async function rewardedLast30Days(db: Db, referrerUserId: string): Promise<number> {
  const r = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(referral)
    .where(
      and(
        eq(referral.referrerUserId, referrerUserId),
        eq(referral.status, 'rewarded'),
        gt(referral.rewardedAt, sql`now() - interval '30 days'`),
      ),
    );
  return r[0]?.n ?? 0;
}

async function shopOf(db: Db, userId: string): Promise<string | null> {
  const r = await db
    .select({ id: vendorUser.vendorId })
    .from(vendorUser)
    .where(and(eq(vendorUser.userId, userId), eq(vendorUser.role, 'owner')))
    .limit(1);
  return r[0]?.id ?? null;
}

async function give(db: Db, referralId: string, vendorId: string): Promise<boolean> {
  // All or nothing (AUD-64): marked as rewarded without the gift, a failure
  // halfway would lose the reward for good.
  return db.transaction(async (tx) => {
    // The status change is the lock: a row is rewarded once.
    const done = await tx
      .update(referral)
      .set({ status: 'rewarded', rewardedAt: new Date() })
      .where(and(eq(referral.id, referralId), inArray(referral.status, ['joined', 'earned'])))
      .returning({ id: referral.id });
    if (done.length === 0) return false;
    await tx
      .update(vendor)
      .set({ giftBoosts: sql`${vendor.giftBoosts} + 1` })
      .where(eq(vendor.id, vendorId));
    await tx.insert(walletTransaction).values({
      id: randomUUID(),
      vendorId,
      kind: 'purchase',
      amountCents: 0,
      points: 0,
      description: 'Convite: 1 destaque grátis',
    });
    return true;
  });
}

/** A friend just published their first listing: reward who invited them. */
export async function rewardFirstListing(db: Db, referredUserId: string): Promise<void> {
  const row = (
    await db
      .select({ id: referral.id, referrer: referral.referrerUserId })
      .from(referral)
      .where(and(eq(referral.referredUserId, referredUserId), eq(referral.status, 'joined')))
      .limit(1)
  )[0];
  if (!row) return;
  if ((await rewardedLast30Days(db, row.referrer)) >= MONTHLY_CAP) return;
  const shop = await shopOf(db, row.referrer);
  if (shop) await give(db, row.id, shop);
  else
    await db
      .update(referral)
      .set({ status: 'earned' })
      .where(and(eq(referral.id, row.id), eq(referral.status, 'joined')));
}

/** The inviter's shop now exists: give the rewards that were waiting. */
export async function grantEarned(db: Db, referrerUserId: string, vendorId: string): Promise<void> {
  const rows = await db
    .select({ id: referral.id })
    .from(referral)
    .where(and(eq(referral.referrerUserId, referrerUserId), eq(referral.status, 'earned')));
  for (const r of rows) {
    if ((await rewardedLast30Days(db, referrerUserId)) >= MONTHLY_CAP) return;
    await give(db, r.id, vendorId);
  }
}
