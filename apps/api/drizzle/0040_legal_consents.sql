-- LEGAL-01: two consents the Electronic Transactions Law review asked for.
-- 1) The person agreed, when opening the account, that their data is handled
--    outside Mozambique (hosting, notifications, WhatsApp, AI, error logs).
-- 2) The buyer of a paid service asked for it to start at once, which ends the
--    7-day cooling-off period (Lei 3/2017, artigo 46). Kept on the wallet line.
-- Additive only (docs/runbooks/migracoes.md).
ALTER TABLE "app_user"
  ADD COLUMN IF NOT EXISTS "data_transfer_consent_at" timestamp with time zone;
ALTER TABLE "wallet_transaction"
  ADD COLUMN IF NOT EXISTS "immediate_start" boolean NOT NULL DEFAULT false;
