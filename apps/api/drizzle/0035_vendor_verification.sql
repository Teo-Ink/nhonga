-- GROW-02: a seller asks for the "Vendedor verificado" selo; the team checks
-- the person or the shop and approves or declines. Additive only
-- (docs/runbooks/migracoes.md).
ALTER TABLE "vendor" ADD COLUMN IF NOT EXISTS "verification_requested_at" timestamp with time zone;
CREATE INDEX IF NOT EXISTS "vendor_verification_requested_idx"
  ON "vendor" ("verification_requested_at") WHERE "verification_requested_at" IS NOT NULL;
