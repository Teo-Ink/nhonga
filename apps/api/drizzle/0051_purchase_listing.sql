-- AUD-76: what the listing said when it was bought. A seller can edit the words,
-- the photos and the category afterwards; a dispute is judged on what was sold.
ALTER TABLE "protected_purchase" ADD COLUMN IF NOT EXISTS "listing" jsonb;
