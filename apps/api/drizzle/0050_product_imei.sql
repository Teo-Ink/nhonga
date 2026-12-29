-- TRUST-01: a seller may give a phone's IMEI. It is never shown: the listing only
-- says that Nhonga has it. The same IMEI in two shops is looked at by the team.
ALTER TABLE "product" ADD COLUMN IF NOT EXISTS "imei" text;
CREATE INDEX IF NOT EXISTS "product_imei_idx" ON "product" ("imei") WHERE "imei" IS NOT NULL;
