-- A scheduled session reminder that is more than 10 minutes late is marked missed and never sent.
-- The status check is replaced by a wider one. No column or row is dropped.
ALTER TABLE "sms_session_reminders" DROP CONSTRAINT "sms_session_reminders_status";
--> statement-breakpoint
ALTER TABLE "sms_session_reminders" ADD CONSTRAINT "sms_session_reminders_status" CHECK ("sms_session_reminders"."status" in ('scheduled', 'cancelled', 'queued', 'missed'));
