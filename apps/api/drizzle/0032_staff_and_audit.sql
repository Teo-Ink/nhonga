-- SEC-02: staff accounts with roles, and a record of what staff do.
--
-- Until now the ops routes took one shared secret (x-admin-token): nobody
-- could tell who refunded a payment or answered a complaint, and taking
-- access away from one person meant rotating the secret for everyone.
--
-- A staff member is an ordinary account (signs in with the code sent to
-- their phone) that has a row here. Roles:
--   admin    everything, including who is staff
--   support  complaints, alerts, campaigns and promotions (read)
--   finance  payments and refunds
-- Additive only (docs/runbooks/migracoes.md).
CREATE TABLE IF NOT EXISTS "staff_member" (
  "user_id" uuid PRIMARY KEY REFERENCES "app_user"("id") ON DELETE CASCADE,
  "role" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  -- Who granted it; NULL when it was the bootstrap token.
  "created_by" uuid REFERENCES "app_user"("id") ON DELETE SET NULL,
  -- Set when access is taken away. The row stays, so the audit log keeps
  -- making sense.
  "disabled_at" timestamp with time zone,
  CONSTRAINT "staff_member_role_check" CHECK ("role" in ('admin','support','finance'))
);

-- One row per call to an ops route that was let in. Never updated or deleted
-- by the application.
CREATE TABLE IF NOT EXISTS "staff_audit_log" (
  "id" uuid PRIMARY KEY,
  "at" timestamp with time zone NOT NULL DEFAULT now(),
  -- 'staff' (a signed-in staff member) or 'token' (the bootstrap token).
  "actor_kind" text NOT NULL,
  "actor_user_id" uuid REFERENCES "app_user"("id") ON DELETE SET NULL,
  "actor_role" text,
  -- Controller and handler, e.g. "Checkout.refund".
  "action" text NOT NULL,
  "method" text NOT NULL,
  "path" text NOT NULL,
  -- HTTP status of the answer.
  "status" integer NOT NULL,
  "ip" text,
  "request_id" text,
  -- Route parameters, query and body of the call (bounded in size).
  "detail" jsonb,
  CONSTRAINT "staff_audit_log_actor_kind_check" CHECK ("actor_kind" in ('staff','token'))
);
CREATE INDEX IF NOT EXISTS "staff_audit_log_at_idx" ON "staff_audit_log" ("at" DESC);
CREATE INDEX IF NOT EXISTS "staff_audit_log_actor_idx" ON "staff_audit_log" ("actor_user_id", "at" DESC);
