-- One sign-in standard (owner's decision, 20 Dec 2026): every account has a
-- verified phone, sign-in codes come by SMS from Amazon Cognito, Google and
-- Facebook stay optional, and Sign in with Apple joins them on the iPhone.
-- Additive only: nothing is deleted.

-- Who sent the code: 'local' (the API's own code, hashed: tests and the app
-- stores' review number) or 'cognito' (Cognito made and sent it; the API
-- keeps Cognito's session for the answer, never the code).
ALTER TABLE "otp_challenge"
  ADD COLUMN IF NOT EXISTS "provider" text NOT NULL DEFAULT 'local';
ALTER TABLE "otp_challenge"
  ADD COLUMN IF NOT EXISTS "provider_session" text;
ALTER TABLE "otp_challenge" DROP CONSTRAINT IF EXISTS "otp_challenge_provider_check";
ALTER TABLE "otp_challenge"
  ADD CONSTRAINT "otp_challenge_provider_check" CHECK ("provider" IN ('local', 'cognito'));

-- Set when an account is opened with Google, Facebook or Apple and has no
-- number yet. Such an account can do nothing until a number is confirmed by
-- SMS; when that number already has a Nhonga account, the provider is linked
-- to that account instead. Accounts opened before this change keep NULL and
-- are never merged: they are only asked to confirm a number.
ALTER TABLE "app_user"
  ADD COLUMN IF NOT EXISTS "pending_phone_since" timestamp with time zone;

ALTER TABLE "user_identity" DROP CONSTRAINT IF EXISTS "user_identity_provider_check";
ALTER TABLE "user_identity"
  ADD CONSTRAINT "user_identity_provider_check" CHECK ("provider" IN ('google', 'facebook', 'apple'));
