-- Session reminder texts. Additive: one new table, two new nullable columns on sms_messages, a wider kind
-- check (the old check is replaced by one that also allows 'session_reminder'; no column or row is dropped),
-- two new checks, and indexes. No text is inserted. Staff schedule each one. A reminder is sent at most
-- once per learner and once per number: the two partial unique indexes.
ALTER TABLE "sms_messages" ADD COLUMN "reminder_id" text;
--> statement-breakpoint
ALTER TABLE "sms_messages" ADD COLUMN "user_id" text;
--> statement-breakpoint
ALTER TABLE "sms_messages" DROP CONSTRAINT "sms_messages_kind";
--> statement-breakpoint
ALTER TABLE "sms_messages" ADD CONSTRAINT "sms_messages_kind" CHECK ("sms_messages"."kind" in ('optin_confirmation', 'session_reminder'));
--> statement-breakpoint
ALTER TABLE "sms_messages" ADD CONSTRAINT "sms_messages_reminder_shape" CHECK ("sms_messages"."kind" <> 'session_reminder' or ("sms_messages"."reminder_id" is not null and "sms_messages"."user_id" is not null and "sms_messages"."program" and not "sms_messages"."marketing"));
--> statement-breakpoint
CREATE UNIQUE INDEX "sms_messages_reminder_user_idx" ON "sms_messages" USING btree ("reminder_id","user_id") WHERE "sms_messages"."kind" = 'session_reminder';
--> statement-breakpoint
CREATE UNIQUE INDEX "sms_messages_reminder_phone_idx" ON "sms_messages" USING btree ("reminder_id","phone") WHERE "sms_messages"."kind" = 'session_reminder';
--> statement-breakpoint
CREATE INDEX "sms_messages_reminder_idx" ON "sms_messages" USING btree ("reminder_id");
--> statement-breakpoint
CREATE TABLE "sms_session_reminders" (
	"id" text PRIMARY KEY NOT NULL,
	"cohort_id" text NOT NULL,
	"session_id" text NOT NULL,
	"body" text NOT NULL,
	"send_at" bigint NOT NULL,
	"status" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" bigint NOT NULL,
	"cancelled_by" text,
	"cancelled_at" bigint,
	CONSTRAINT "sms_session_reminders_status" CHECK ("sms_session_reminders"."status" in ('scheduled', 'cancelled', 'queued')),
	CONSTRAINT "sms_session_reminders_body" CHECK (char_length(btrim("sms_session_reminders"."body")) between 1 and 1000),
	CONSTRAINT "sms_session_reminders_cancel" CHECK (("sms_session_reminders"."status" <> 'cancelled' and "sms_session_reminders"."cancelled_at" is null and "sms_session_reminders"."cancelled_by" is null) or ("sms_session_reminders"."status" = 'cancelled' and "sms_session_reminders"."cancelled_at" is not null and "sms_session_reminders"."cancelled_by" is not null))
);
--> statement-breakpoint
CREATE INDEX "sms_session_reminders_due_idx" ON "sms_session_reminders" USING btree ("status","send_at");
--> statement-breakpoint
CREATE INDEX "sms_session_reminders_cohort_idx" ON "sms_session_reminders" USING btree ("cohort_id","send_at");
