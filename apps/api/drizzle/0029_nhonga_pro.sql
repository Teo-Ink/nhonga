-- PRO-01: Nhonga Pro has three paid plans instead of one.
--
-- pro_plan says which plan a shop is on (pro_until already says until when).
-- boost_credits are the 7-day highlights a plan includes; they are added when
-- a period is paid and can only be spent while the plan is active.
-- Shops that are Pro today were sold the single old plan, which is Pro Loja.
ALTER TABLE "vendor" ADD COLUMN IF NOT EXISTS "pro_plan" text;
ALTER TABLE "vendor" ADD COLUMN IF NOT EXISTS "boost_credits" integer NOT NULL DEFAULT 0;
UPDATE "vendor" SET "pro_plan" = 'pro_loja' WHERE "pro_plan" IS NULL AND "pro_until" > now();
DO $$ BEGIN
  ALTER TABLE "vendor" ADD CONSTRAINT "vendor_boost_credits_check" CHECK ("boost_credits" >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
