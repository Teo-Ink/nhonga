-- PRO-04: renewal reminders. Each column holds the pro_until value the notice
-- was sent for, so a renewed plan gets its own notices and none is sent twice.
ALTER TABLE "vendor" ADD COLUMN IF NOT EXISTS "pro_reminded_for" timestamp with time zone;
ALTER TABLE "vendor" ADD COLUMN IF NOT EXISTS "pro_ended_notified_for" timestamp with time zone;
