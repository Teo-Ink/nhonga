-- GROW-09: "Loja fundadora" — the first shops to join get three months of
-- Pro Loja and a numbered selo. Additive only (docs/runbooks/migracoes.md).
ALTER TABLE "vendor" ADD COLUMN IF NOT EXISTS "founder_number" integer;
CREATE UNIQUE INDEX IF NOT EXISTS "vendor_founder_number_key"
  ON "vendor" ("founder_number") WHERE "founder_number" IS NOT NULL;
