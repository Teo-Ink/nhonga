-- AUD-81: the money of every protected purchase, one line per movement, only
-- ever added to. An open purchase sums to what is held; an ended one to zero.
CREATE TABLE IF NOT EXISTS "purchase_ledger" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "purchase_id" uuid NOT NULL REFERENCES "protected_purchase"("id"),
  "vendor_id" uuid NOT NULL REFERENCES "vendor"("id"),
  "kind" text NOT NULL,
  "amount_cents" bigint NOT NULL,
  "simulated" boolean NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "purchase_ledger_kind_check" CHECK ("kind" IN ('held', 'refund', 'payout', 'commission')),
  CONSTRAINT "purchase_ledger_sign_check" CHECK (
    ("kind" = 'held' AND "amount_cents" > 0) OR ("kind" <> 'held' AND "amount_cents" <= 0)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_ledger_once_key" ON "purchase_ledger" ("purchase_id", "kind");
CREATE INDEX IF NOT EXISTS "purchase_ledger_vendor_idx" ON "purchase_ledger" ("vendor_id");
CREATE OR REPLACE FUNCTION purchase_ledger_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'purchase_ledger is append-only';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS purchase_ledger_no_change ON "purchase_ledger";
CREATE TRIGGER purchase_ledger_no_change BEFORE UPDATE OR DELETE ON "purchase_ledger"
  FOR EACH ROW EXECUTE FUNCTION purchase_ledger_append_only();
-- Purchases made before the ledger existed get their lines now.
INSERT INTO "purchase_ledger" ("purchase_id", "vendor_id", "kind", "amount_cents", "simulated", "created_at")
SELECT "id", "vendor_id", 'held', "price_cents" + "shipping_cents", "simulated", "paid_at"
FROM "protected_purchase" WHERE "paid_at" IS NOT NULL
ON CONFLICT DO NOTHING;
INSERT INTO "purchase_ledger" ("purchase_id", "vendor_id", "kind", "amount_cents", "simulated", "created_at")
SELECT p."id", p."vendor_id", k.kind, -k.cents, p."simulated", p."closed_at"
FROM "protected_purchase" p
CROSS JOIN LATERAL (VALUES
  ('refund', COALESCE(p."refund_cents", 0)),
  ('payout', COALESCE(p."payout_cents", 0)),
  ('commission', COALESCE(p."kept_cents", 0))
) AS k(kind, cents)
WHERE p."paid_at" IS NOT NULL AND p."status" IN ('completed', 'refunded')
ON CONFLICT DO NOTHING;
