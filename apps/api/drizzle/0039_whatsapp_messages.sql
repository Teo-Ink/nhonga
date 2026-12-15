-- MSG-WA: WhatsApp notice when a new message arrives in a Nhonga conversation.
-- Opt-in per user (off by default); one notice per conversation and side per
-- hour, tracked on the conversation. Additive only (docs/runbooks/migracoes.md).
ALTER TABLE "notification_pref"
  ADD COLUMN IF NOT EXISTS "whatsapp_messages" boolean NOT NULL DEFAULT false;
ALTER TABLE "conversation"
  ADD COLUMN IF NOT EXISTS "buyer_wa_at" timestamp with time zone;
ALTER TABLE "conversation"
  ADD COLUMN IF NOT EXISTS "seller_wa_at" timestamp with time zone;
