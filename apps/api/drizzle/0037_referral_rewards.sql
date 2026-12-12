-- GROW-08: "Convide e ganhe". A shop earns a free 7-day highlight when a friend
-- it invited publishes their first listing. Gift highlights do not need a Pro
-- plan, so they are counted apart from the plan's. Additive only
-- (docs/runbooks/migracoes.md).
ALTER TABLE "vendor" ADD COLUMN IF NOT EXISTS "gift_boosts" integer NOT NULL DEFAULT 0;
ALTER TABLE "referral" ADD COLUMN IF NOT EXISTS "rewarded_at" timestamp with time zone;
-- New statuses 'joined' and 'earned'. Widening the check keeps the old values
-- valid, so the code running before this release still works.
ALTER TABLE "referral" DROP CONSTRAINT IF EXISTS "referral_status_check";
ALTER TABLE "referral" ADD CONSTRAINT "referral_status_check"
  CHECK ("status" IN ('pending', 'joined', 'earned', 'rewarded'));
