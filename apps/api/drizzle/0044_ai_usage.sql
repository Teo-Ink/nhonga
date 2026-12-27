-- AUD-65: the monthly ceiling on AI spending was counted in the memory of each
-- API task, so every deploy or restart set it back to zero. One row per month.
CREATE TABLE IF NOT EXISTS "ai_usage_month" (
  "month" text PRIMARY KEY,
  "tokens" bigint NOT NULL DEFAULT 0
);
