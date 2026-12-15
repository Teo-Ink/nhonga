-- AUD-14: moderation of messages between users. A participant reports a
-- message, or the scam rules flag it (reporter_user_id null); the team can
-- remove a message. Additive only (docs/runbooks/migracoes.md).
ALTER TABLE "message" ADD COLUMN IF NOT EXISTS "removed_at" timestamp with time zone;
CREATE TABLE IF NOT EXISTS "message_report" (
  "id" uuid PRIMARY KEY,
  "message_id" uuid NOT NULL REFERENCES "message"("id") ON DELETE CASCADE,
  "conversation_id" uuid NOT NULL REFERENCES "conversation"("id") ON DELETE CASCADE,
  "reporter_user_id" uuid REFERENCES "app_user"("id") ON DELETE CASCADE,
  "reason" text NOT NULL,
  "note" text,
  "status" text NOT NULL DEFAULT 'open',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "message_report_reason_check" CHECK ("reason" in
    ('scam','offensive','spam','other','auto_advance','auto_code','auto_reversal','auto_link')),
  CONSTRAINT "message_report_status_check" CHECK ("status" in ('open','reviewed','dismissed'))
);
CREATE INDEX IF NOT EXISTS "message_report_status_idx" ON "message_report" ("status");
CREATE INDEX IF NOT EXISTS "message_report_message_idx" ON "message_report" ("message_id");
CREATE UNIQUE INDEX IF NOT EXISTS "message_report_once_key"
  ON "message_report" ("message_id", "reporter_user_id") WHERE "reporter_user_id" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "message_report_auto_key"
  ON "message_report" ("message_id") WHERE "reporter_user_id" IS NULL;
