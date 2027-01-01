-- AUD-78: a return had no deadline and no proof that the buyer sent the product.
-- The buyer now shows a photo of the hand-over to the carrier, both steps have
-- a deadline, and the team is told when one is missed. A person still decides.
ALTER TABLE "protected_purchase"
  ADD COLUMN IF NOT EXISTS "return_due_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "return_sent_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "return_note" text,
  ADD COLUMN IF NOT EXISTS "return_alerted_at" timestamptz;
--> statement-breakpoint
ALTER TABLE "purchase_photo" DROP CONSTRAINT IF EXISTS "purchase_photo_step_check";
--> statement-breakpoint
ALTER TABLE "purchase_photo"
  ADD CONSTRAINT "purchase_photo_step_check"
  CHECK ("step" IN ('sent','received','dispute','answer','return'));
--> statement-breakpoint
-- Returns already asked for get the deadline counted from today.
UPDATE "protected_purchase"
   SET "return_due_at" = now() + interval '7 days'
 WHERE "status" = 'disputed'
   AND "return_requested_at" IS NOT NULL
   AND "returned_at" IS NULL
   AND "return_due_at" IS NULL;
