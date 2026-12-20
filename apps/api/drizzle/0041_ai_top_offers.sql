-- AI-08: the "Modo IA" top 5, its free-appearance limit and price offers.
-- 1) A seller without a paid plan appears in the AI top 5 at most 30 times a
--    month. Each viewer counts once per seller per month, so one person
--    searching again (or a rival searching on purpose) cannot use them up.
-- 2) "Visibilidade IA" (200 MT for 30 days) lifts that limit; Pro plans
--    include it. Kept apart from pro_until so it carries no Pro selo.
-- 3) A buyer proposes a price; the seller accepts, declines or answers with
--    another price. An accepted or answered price is private to that buyer
--    and lasts 7 days. The deal itself is still made between the two.
-- Additive only (docs/runbooks/migracoes.md).
ALTER TABLE "vendor"
  ADD COLUMN IF NOT EXISTS "ai_unlimited_until" timestamp with time zone;

CREATE TABLE IF NOT EXISTS "ai_appearance" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "vendor_id" uuid NOT NULL REFERENCES "vendor"("id") ON DELETE CASCADE,
  "month" text NOT NULL,
  "viewer_key" text NOT NULL,
  "product_id" uuid REFERENCES "product"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "ai_appearance_vendor_month_viewer_key"
  ON "ai_appearance" ("vendor_id", "month", "viewer_key");

CREATE TABLE IF NOT EXISTS "price_offer" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "product_id" uuid NOT NULL REFERENCES "product"("id") ON DELETE CASCADE,
  "vendor_id" uuid NOT NULL REFERENCES "vendor"("id") ON DELETE CASCADE,
  "buyer_user_id" uuid NOT NULL REFERENCES "app_user"("id") ON DELETE CASCADE,
  "offer_cents" bigint NOT NULL CHECK ("offer_cents" > 0),
  "list_price_cents" bigint NOT NULL,
  "counter_cents" bigint CHECK ("counter_cents" IS NULL OR "counter_cents" > 0),
  "note" text,
  "status" text NOT NULL DEFAULT 'pending'
    CHECK ("status" IN ('pending', 'accepted', 'countered', 'declined')),
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "responded_at" timestamp with time zone,
  "private_until" timestamp with time zone
);
CREATE UNIQUE INDEX IF NOT EXISTS "price_offer_one_pending_key"
  ON "price_offer" ("product_id", "buyer_user_id") WHERE "status" = 'pending';
CREATE INDEX IF NOT EXISTS "price_offer_vendor_idx" ON "price_offer" ("vendor_id", "created_at");
CREATE INDEX IF NOT EXISTS "price_offer_buyer_idx" ON "price_offer" ("buyer_user_id", "created_at");
