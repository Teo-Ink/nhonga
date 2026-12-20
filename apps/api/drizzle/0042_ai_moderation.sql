-- AI-09: one queue for the team, filled by photo checks (Amazon Rekognition),
-- word rules and the AI: new listings, reported listings, reported messages
-- and complaints. The AI suggests; a person decides. Additive only.
CREATE TABLE IF NOT EXISTS "moderation_case" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "kind" text NOT NULL CHECK ("kind" IN ('listing', 'report', 'message', 'complaint')),
  "product_id" uuid REFERENCES "product"("id") ON DELETE CASCADE,
  "vendor_id" uuid REFERENCES "vendor"("id") ON DELETE CASCADE,
  "message_id" uuid,
  "complaint_reference" text,
  "risk" integer NOT NULL DEFAULT 0 CHECK ("risk" BETWEEN 0 AND 100),
  "verdict" text NOT NULL DEFAULT 'review' CHECK ("verdict" IN ('allow', 'review', 'block')),
  "reasons" text[] NOT NULL DEFAULT '{}',
  "suggestion" text,
  "draft_reply" text,
  -- 'hold' when the listing was hidden until a decision.
  "action" text,
  "ai_used" boolean NOT NULL DEFAULT false,
  "status" text NOT NULL DEFAULT 'open'
    CHECK ("status" IN ('open', 'approved', 'removed', 'dismissed')),
  "decided_by" text,
  "decided_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "moderation_case_open_idx"
  ON "moderation_case" ("status", "risk" DESC, "created_at" DESC);
-- One open case per listing and kind: a second report updates the first.
CREATE UNIQUE INDEX IF NOT EXISTS "moderation_case_open_product_key"
  ON "moderation_case" ("kind", "product_id") WHERE "status" = 'open' AND "product_id" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "moderation_case_open_message_key"
  ON "moderation_case" ("message_id") WHERE "status" = 'open' AND "message_id" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "moderation_case_complaint_key"
  ON "moderation_case" ("complaint_reference") WHERE "complaint_reference" IS NOT NULL;
