-- BUY-02: a dispute may need the product back before the money is returned. The
-- team asks for it, the seller pays the carrier and says when it arrived. Only
-- adds; the code before it still works.
ALTER TABLE "protected_purchase" ADD COLUMN IF NOT EXISTS "return_requested_at" timestamptz;
ALTER TABLE "protected_purchase" ADD COLUMN IF NOT EXISTS "returned_at" timestamptz;
