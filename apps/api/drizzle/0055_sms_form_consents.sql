-- D-287: an SMS consent given on a public sign-up form (the December waitlist on /ai101 today), where the
-- person has no account. One new table and nothing else (additive): no existing table, column or row
-- changes. One row per box checked and submitted, with the consent's proof and the same GoHighLevel queue
-- columns as `sms_consents`.
CREATE TABLE "sms_form_consents" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"phone" text NOT NULL,
	"consent_at" bigint NOT NULL,
	"consent_text" text NOT NULL,
	"consent_text_version" text NOT NULL,
	"terms_version" text,
	"source_form" text NOT NULL,
	"source_url" text NOT NULL,
	"ghl_contact_id" text,
	"ghl_synced_at" bigint,
	"ghl_attempts" integer DEFAULT 0 NOT NULL,
	"ghl_next_attempt_at" bigint,
	"ghl_error" text,
	"ghl_sync_stamp" text,
	"ghl_last_attempt_at" bigint,
	CONSTRAINT "sms_form_consents_phone_e164" CHECK ("sms_form_consents"."phone" ~ '^[+][0-9]{8,15}$')
);
--> statement-breakpoint
CREATE INDEX "sms_form_consents_email_idx" ON "sms_form_consents" USING btree ("email","consent_at");
