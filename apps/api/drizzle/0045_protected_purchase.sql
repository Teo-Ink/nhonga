-- BUY-01: "Compra Protegida". The buyer pays, the money is held by the payment
-- partner, and the seller is paid once the buyer has the product and is happy
-- with it. Only adds; the code before it still works.
ALTER TABLE "product" ADD COLUMN IF NOT EXISTS "protected_purchase" boolean NOT NULL DEFAULT false;
-- What the daily carrier ("portador") costs the buyer, within the seller's
-- province and to another one. 0 = included in the price; null = not sent there.
ALTER TABLE "product" ADD COLUMN IF NOT EXISTS "ship_same_cents" bigint CHECK ("ship_same_cents" >= 0);
ALTER TABLE "product" ADD COLUMN IF NOT EXISTS "ship_other_cents" bigint CHECK ("ship_other_cents" >= 0);

CREATE TABLE IF NOT EXISTS "protected_purchase" (
  "id" uuid PRIMARY KEY,
  "reference" text NOT NULL UNIQUE,
  "product_id" uuid REFERENCES "product" ("id") ON DELETE SET NULL,
  "product_title" text NOT NULL,
  "product_slug" text NOT NULL,
  "vendor_id" uuid NOT NULL REFERENCES "vendor" ("id"),
  "buyer_user_id" uuid NOT NULL REFERENCES "app_user" ("id"),
  "price_cents" bigint NOT NULL CHECK ("price_cents" > 0),
  -- Paid by the buyer on top of the price, for the carrier: no commission on it.
  "shipping_cents" bigint NOT NULL DEFAULT 0 CHECK ("shipping_cents" >= 0),
  "commission_cents" bigint NOT NULL CHECK ("commission_cents" >= 0),
  -- The end of it: what went back to the buyer, what the seller got and what
  -- Nhonga kept. Together they are always price + shipping.
  "refund_cents" bigint,
  "payout_cents" bigint,
  "kept_cents" bigint,
  -- True while no real money moves (test environments).
  "simulated" boolean NOT NULL,
  "status" text NOT NULL,
  "deliver_province" text NOT NULL,
  "other_province" boolean NOT NULL,
  "deliver_to" text NOT NULL,
  -- Somebody else may receive it: a relative in another province.
  "receiver_name" text,
  "receiver_phone" text,
  -- Opens the receiver's page (photo and "I have it"), without an account.
  "receive_token" text NOT NULL UNIQUE,
  "received_by" text,
  "delivery_code" text NOT NULL,
  "code_attempts" integer NOT NULL DEFAULT 0,
  "ship_note" text,
  "ship_by" timestamptz,
  "release_at" timestamptz,
  "paid_at" timestamptz,
  "shipped_at" timestamptz,
  "delivered_at" timestamptz,
  "disputed_at" timestamptz,
  "dispute_reason" text,
  "dispute_text" text,
  "seller_answer" text,
  "seller_answered_at" timestamptz,
  "decision_note" text,
  "decided_by" uuid,
  "closed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "protected_purchase_status_check" CHECK ("status" IN
    ('awaiting_payment','paid','shipped','delivered','disputed','completed','refunded','cancelled')),
  CONSTRAINT "protected_purchase_split_check" CHECK ("payout_cents" IS NULL OR
    ("refund_cents" >= 0 AND "payout_cents" >= 0 AND "kept_cents" >= 0
     AND "refund_cents" + "payout_cents" + "kept_cents" = "price_cents" + "shipping_cents"))
);
CREATE INDEX IF NOT EXISTS "protected_purchase_buyer_idx" ON "protected_purchase" ("buyer_user_id", "created_at");
CREATE INDEX IF NOT EXISTS "protected_purchase_vendor_idx" ON "protected_purchase" ("vendor_id", "created_at");
CREATE INDEX IF NOT EXISTS "protected_purchase_product_idx" ON "protected_purchase" ("product_id");
CREATE INDEX IF NOT EXISTS "protected_purchase_open_idx" ON "protected_purchase" ("status")
  WHERE "status" IN ('awaiting_payment','paid','shipped','delivered','disputed');

-- Photos that prove what was sent and what arrived. Kept here, not with the
-- listing photos, because those have public addresses: only the two people in
-- the purchase, the receiver and the team may see these.
CREATE TABLE IF NOT EXISTS "purchase_photo" (
  "id" uuid PRIMARY KEY,
  "purchase_id" uuid NOT NULL REFERENCES "protected_purchase" ("id") ON DELETE CASCADE,
  "step" text NOT NULL CHECK ("step" IN ('sent','received','dispute','answer')),
  "content_type" text NOT NULL,
  "data_base64" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "purchase_photo_purchase_idx" ON "purchase_photo" ("purchase_id", "created_at");
