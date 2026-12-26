-- Indexes for foreign keys the code uses: deleting an account, a shop or a
-- listing looks each of these up. Only adds indexes; the code before it still works.
CREATE INDEX IF NOT EXISTS "ai_appearance_product_idx" ON "ai_appearance" ("product_id");
CREATE INDEX IF NOT EXISTS "app_handoff_user_idx" ON "app_handoff" ("user_id");
CREATE INDEX IF NOT EXISTS "complaint_user_idx" ON "complaint" ("user_id");
CREATE INDEX IF NOT EXISTS "conversation_product_idx" ON "conversation" ("product_id");
CREATE INDEX IF NOT EXISTS "listing_report_reporter_idx" ON "listing_report" ("reporter_user_id");
CREATE INDEX IF NOT EXISTS "message_sender_idx" ON "message" ("sender_user_id");
CREATE INDEX IF NOT EXISTS "message_report_conversation_idx" ON "message_report" ("conversation_id");
CREATE INDEX IF NOT EXISTS "message_report_reporter_idx" ON "message_report" ("reporter_user_id");
CREATE INDEX IF NOT EXISTS "moderation_case_product_idx" ON "moderation_case" ("product_id");
CREATE INDEX IF NOT EXISTS "moderation_case_vendor_idx" ON "moderation_case" ("vendor_id");
CREATE INDEX IF NOT EXISTS "product_banner_idx" ON "product" ("banner_id");
CREATE INDEX IF NOT EXISTS "review_author_idx" ON "review" ("author_user_id");
CREATE INDEX IF NOT EXISTS "review_product_idx" ON "review" ("product_id");
CREATE INDEX IF NOT EXISTS "vendor_district_idx" ON "vendor" ("district_id");
