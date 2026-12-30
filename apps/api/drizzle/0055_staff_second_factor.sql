-- SEC-29: staff signed in with the phone code alone. A staff member can now add
-- an authenticator app (TOTP, RFC 6238); once they have, ops routes ask for its
-- code on each new session. The secret is read by no route.
CREATE TABLE IF NOT EXISTS "staff_second_factor" (
  "user_id" uuid PRIMARY KEY REFERENCES "staff_member" ("user_id") ON DELETE CASCADE,
  "secret" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "confirmed_at" timestamptz,
  -- The last 30-second step accepted: a code is good once.
  "last_step" bigint NOT NULL DEFAULT 0,
  "failed" integer NOT NULL DEFAULT 0,
  "locked_until" timestamptz
);
--> statement-breakpoint
-- Which sessions have shown the code, and until when.
CREATE TABLE IF NOT EXISTS "staff_session_check" (
  "token_hash" text PRIMARY KEY,
  "user_id" uuid NOT NULL REFERENCES "staff_member" ("user_id") ON DELETE CASCADE,
  "verified_until" timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_session_check_user_idx" ON "staff_session_check" ("user_id");
