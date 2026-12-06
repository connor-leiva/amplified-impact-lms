-- D-290: Twilio SMS, the opt-in confirmation and STOP/START. Additive only: three new tables with their indexes and
-- CHECKs. No existing table, column, constraint or row changes, and nothing is dropped. The consents themselves stay
-- in `sms_consents` (0054, 0055) and `sms_form_consents` (0055, 0056), as recorded.
--
-- 1. `sms_messages`: every text sent (or not sent) through Twilio's Messaging API, with Twilio's message SID and
--    status. Two partial unique indexes keep one opt-in confirmation per number per box among the messages on their
--    way or sent.
CREATE TABLE "sms_messages" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"phone" text NOT NULL,
	"kind" text NOT NULL,
	"program" boolean DEFAULT false NOT NULL,
	"marketing" boolean DEFAULT false NOT NULL,
	"body" text NOT NULL,
	"state" text NOT NULL,
	"source_form" text NOT NULL,
	"source_url" text,
	"consent_table" text,
	"consent_id" text,
	"twilio_sid" text,
	"twilio_status" text,
	"error_code" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" bigint,
	"created_at" bigint NOT NULL,
	"sent_at" bigint,
	"status_at" bigint,
	CONSTRAINT "sms_messages_phone_e164" CHECK ("sms_messages"."phone" ~ '^[+][0-9]{8,15}$'),
	CONSTRAINT "sms_messages_kind" CHECK ("sms_messages"."kind" in ('optin_confirmation')),
	CONSTRAINT "sms_messages_state" CHECK ("sms_messages"."state" in ('pending', 'sending', 'sent', 'disabled', 'suppressed', 'failed')),
	CONSTRAINT "sms_messages_confirms" CHECK ("sms_messages"."kind" <> 'optin_confirmation' or "sms_messages"."program" or "sms_messages"."marketing"),
	CONSTRAINT "sms_messages_sent_sid" CHECK ("sms_messages"."state" <> 'sent' or "sms_messages"."twilio_sid" is not null),
	CONSTRAINT "sms_messages_consent_table" CHECK ("sms_messages"."consent_table" is null or "sms_messages"."consent_table" in ('sms_consents', 'sms_form_consents'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sms_messages_twilio_sid_idx" ON "sms_messages" USING btree ("twilio_sid");
--> statement-breakpoint
CREATE UNIQUE INDEX "sms_messages_program_once_idx" ON "sms_messages" USING btree ("phone") WHERE "sms_messages"."kind" = 'optin_confirmation' and "sms_messages"."program" and "sms_messages"."state" in ('pending', 'sending', 'sent');
--> statement-breakpoint
CREATE UNIQUE INDEX "sms_messages_marketing_once_idx" ON "sms_messages" USING btree ("phone") WHERE "sms_messages"."kind" = 'optin_confirmation' and "sms_messages"."marketing" and "sms_messages"."state" in ('pending', 'sending', 'sent');
--> statement-breakpoint
CREATE INDEX "sms_messages_due_idx" ON "sms_messages" USING btree ("state","next_attempt_at");
--> statement-breakpoint
-- 2. `sms_opt_outs`: a number's STOP or START, what is on record now, with the GoHighLevel queue columns that copy
--    `sms-optout` and SMS DND to Amplified Impact's own location.
CREATE TABLE "sms_opt_outs" (
	"phone" text PRIMARY KEY NOT NULL,
	"opted_out" boolean NOT NULL,
	"opted_out_at" bigint,
	"opt_out_keyword" text,
	"opted_in_at" bigint,
	"opt_in_keyword" text,
	"updated_at" bigint NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"ghl_contact_id" text,
	"ghl_synced_at" bigint,
	"ghl_attempts" integer DEFAULT 0 NOT NULL,
	"ghl_next_attempt_at" bigint,
	"ghl_error" text,
	"ghl_sync_stamp" text,
	"ghl_last_attempt_at" bigint,
	CONSTRAINT "sms_opt_outs_phone_e164" CHECK ("sms_opt_outs"."phone" ~ '^[+][0-9]{8,15}$'),
	CONSTRAINT "sms_opt_outs_when" CHECK (not "sms_opt_outs"."opted_out" or "sms_opt_outs"."opted_out_at" is not null)
);
--> statement-breakpoint
-- 3. `sms_keyword_events`: every STOP or START reply read, appended, once per Twilio MessageSid. Never the raw body.
CREATE TABLE "sms_keyword_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"message_sid" text NOT NULL,
	"phone" text NOT NULL,
	"kind" text NOT NULL,
	"keyword" text NOT NULL,
	"outcome" text NOT NULL,
	"at" bigint NOT NULL,
	CONSTRAINT "sms_keyword_events_phone_e164" CHECK ("sms_keyword_events"."phone" ~ '^[+][0-9]{8,15}$'),
	CONSTRAINT "sms_keyword_events_kind" CHECK ("sms_keyword_events"."kind" in ('stop', 'start')),
	CONSTRAINT "sms_keyword_events_outcome" CHECK ("sms_keyword_events"."outcome" in ('opted_out', 'opted_in', 'no_consent'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sms_keyword_events_sid_idx" ON "sms_keyword_events" USING btree ("message_sid");
--> statement-breakpoint
CREATE INDEX "sms_keyword_events_phone_idx" ON "sms_keyword_events" USING btree ("phone","at");
