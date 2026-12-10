-- GTM-07: campaigns sold by the team (agreed price, start date, invoice) and
-- a private report link for the advertiser. Additive only
-- (docs/runbooks/migracoes.md).
ALTER TABLE "ad_campaign" ADD COLUMN IF NOT EXISTS "report_token" text;
ALTER TABLE "ad_campaign" ADD COLUMN IF NOT EXISTS "invoice_ref" text;
CREATE UNIQUE INDEX IF NOT EXISTS "ad_campaign_report_token_idx"
  ON "ad_campaign" ("report_token") WHERE "report_token" IS NOT NULL;
