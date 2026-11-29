-- UX-16: a listing has its own place.
--
-- Until now a listing's location was its seller's district, and a new seller
-- was given the first district in the table, so most new ads showed a place
-- nobody chose. The seller now picks province and district when posting.
-- Null keeps the old behaviour (the seller's district) for existing rows.
ALTER TABLE "product" ADD COLUMN IF NOT EXISTS "district_id" uuid REFERENCES "district"("id");
CREATE INDEX IF NOT EXISTS "product_district_idx" ON "product" ("district_id") WHERE "district_id" IS NOT NULL;
