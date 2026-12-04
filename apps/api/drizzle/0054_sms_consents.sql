-- A learner's SMS opt-in (D-285): the optional mobile number and the unchecked consent box on /learn/account, for
-- the "Amplified Impact Updates" text program. Two new tables and nothing else (additive): no existing table,
-- column or row changes. `sms_consents` is what is on record now, one row per learner, with the consent's proof
-- and the same GoHighLevel queue columns as `ghl_logins`; `sms_consent_events` is every change, appended.
CREATE TABLE "sms_consents" (
	"user_id" text PRIMARY KEY NOT NULL,
	"phone" text,
	"sms_consent" boolean DEFAULT false NOT NULL,
	"consent_at" bigint,
	"consent_text" text,
	"consent_text_version" text,
	"terms_version" text,
	"source_form" text,
	"source_url" text,
	"opted_out_at" bigint,
	"opt_out_source" text,
	"confirmation_sent_at" bigint,
	"updated_at" bigint NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"ghl_contact_id" text,
	"ghl_synced_at" bigint,
	"ghl_attempts" integer DEFAULT 0 NOT NULL,
	"ghl_next_attempt_at" bigint,
	"ghl_error" text,
	"ghl_sync_stamp" text,
	"ghl_last_attempt_at" bigint,
	CONSTRAINT "sms_consents_proof" CHECK (not "sms_consents"."sms_consent" or ("sms_consents"."phone" is not null and "sms_consents"."consent_at" is not null and "sms_consents"."consent_text" is not null and "sms_consents"."consent_text_version" is not null and "sms_consents"."source_form" is not null and "sms_consents"."source_url" is not null)),
	CONSTRAINT "sms_consents_phone_e164" CHECK ("sms_consents"."phone" is null or "sms_consents"."phone" ~ '^[+][0-9]{8,15}$')
);
--> statement-breakpoint
CREATE TABLE "sms_consent_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"at" bigint NOT NULL,
	"phone" text,
	"consent_text" text,
	"consent_text_version" text,
	"terms_version" text,
	"source" text NOT NULL,
	"source_url" text,
	CONSTRAINT "sms_consent_events_kind" CHECK ("sms_consent_events"."kind" in ('opt_in', 'opt_out', 'phone'))
);
--> statement-breakpoint
CREATE INDEX "sms_consent_events_user_idx" ON "sms_consent_events" USING btree ("user_id","at");
