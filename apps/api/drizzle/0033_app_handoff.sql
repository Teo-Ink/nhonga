-- AUTH-13: Google and Facebook sign-in from the mobile app.
--
-- The app opens the website's own sign-in in a browser tab (the providers only
-- know the website's return address). When the provider sends the person back,
-- the website does not make a website session: it asks the API for a one-time
-- hand-off code and passes it to the app (nhonga://auth?code=...). The app
-- swaps the code for a session, proving with a secret it kept (PKCE-style:
-- the row holds only the SHA-256 of that secret) that it is the app that
-- started the sign-in. Codes live two minutes and work once.
-- Additive only (docs/runbooks/migracoes.md).
CREATE TABLE IF NOT EXISTS "app_handoff" (
  -- SHA-256 (hex) of the one-time code; the code itself is never stored.
  "code_hash" text PRIMARY KEY,
  "user_id" uuid NOT NULL REFERENCES "app_user"("id") ON DELETE CASCADE,
  -- base64url(SHA-256(verifier)) sent by the app when it started.
  "challenge" text NOT NULL,
  -- True when this sign-in opened a new account.
  "created_account" boolean NOT NULL DEFAULT false,
  "expires_at" timestamp with time zone NOT NULL,
  "used_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "app_handoff_expires_idx" ON "app_handoff" ("expires_at");
