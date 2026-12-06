-- D-287, D-288: the two SMS boxes. Additive only: one new table, new nullable or defaulted columns and new CHECKs
-- on the two tables from 0054. No existing column, constraint or row changes, and nothing is dropped. Every row
-- already in `sms_consents` (a consent to the one box, `sms-optin-v1`) stays box 1, with `marketing_consent` false.
--
-- 1. `sms_form_consents`: one row per submission of a public form that shows the boxes (the /ai101 waitlist and
--    the AI Accelerator's pre-checkout page), each box's consent and words, the submission's proof, the
--    pre-checkout's Payment Link reference and the order it led to, and the GoHighLevel queue columns.
CREATE TABLE "sms_form_consents" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"phone" text,
	"program_consent" boolean DEFAULT false NOT NULL,
	"marketing_consent" boolean DEFAULT false NOT NULL,
	"program_consent_text" text,
	"marketing_consent_text" text,
	"consent_at" bigint NOT NULL,
	"consent_text_version" text NOT NULL,
	"terms_version" text,
	"source_form" text NOT NULL,
	"source_url" text NOT NULL,
	"checkout_ref" text,
	"cart" text,
	"order_id" text,
	"ghl_contact_id" text,
	"ghl_synced_at" bigint,
	"ghl_attempts" integer DEFAULT 0 NOT NULL,
	"ghl_next_attempt_at" bigint,
	"ghl_error" text,
	"ghl_sync_stamp" text,
	"ghl_last_attempt_at" bigint,
	CONSTRAINT "sms_form_consents_phone_e164" CHECK ("sms_form_consents"."phone" is null or "sms_form_consents"."phone" ~ '^[+][0-9]{8,15}$'),
	CONSTRAINT "sms_form_consents_needs_phone" CHECK (not ("sms_form_consents"."program_consent" or "sms_form_consents"."marketing_consent") or "sms_form_consents"."phone" is not null),
	CONSTRAINT "sms_form_consents_program_proof" CHECK (not "sms_form_consents"."program_consent" or "sms_form_consents"."program_consent_text" is not null),
	CONSTRAINT "sms_form_consents_marketing_proof" CHECK (not "sms_form_consents"."marketing_consent" or "sms_form_consents"."marketing_consent_text" is not null),
	CONSTRAINT "sms_form_consents_checkout" CHECK (("sms_form_consents"."checkout_ref" is null) = ("sms_form_consents"."cart" is null))
);
--> statement-breakpoint
CREATE INDEX "sms_form_consents_email_idx" ON "sms_form_consents" USING btree ("email","consent_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "sms_form_consents_checkout_ref_idx" ON "sms_form_consents" USING btree ("checkout_ref");
--> statement-breakpoint
-- 2. `sms_consents`: box 2 for signed-in learners, with the same proof and opt-out as box 1, in its own columns.
ALTER TABLE "sms_consents" ADD COLUMN "marketing_consent" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "sms_consents" ADD COLUMN "marketing_consent_at" bigint;
--> statement-breakpoint
ALTER TABLE "sms_consents" ADD COLUMN "marketing_consent_text" text;
--> statement-breakpoint
ALTER TABLE "sms_consents" ADD COLUMN "marketing_consent_text_version" text;
--> statement-breakpoint
ALTER TABLE "sms_consents" ADD COLUMN "marketing_terms_version" text;
--> statement-breakpoint
ALTER TABLE "sms_consents" ADD COLUMN "marketing_source_form" text;
--> statement-breakpoint
ALTER TABLE "sms_consents" ADD COLUMN "marketing_source_url" text;
--> statement-breakpoint
ALTER TABLE "sms_consents" ADD COLUMN "marketing_opted_out_at" bigint;
--> statement-breakpoint
ALTER TABLE "sms_consents" ADD COLUMN "marketing_opt_out_source" text;
--> statement-breakpoint
ALTER TABLE "sms_consents" ADD CONSTRAINT "sms_consents_marketing_proof" CHECK (not "sms_consents"."marketing_consent" or ("sms_consents"."phone" is not null and "sms_consents"."marketing_consent_at" is not null and "sms_consents"."marketing_consent_text" is not null and "sms_consents"."marketing_consent_text_version" is not null and "sms_consents"."marketing_source_form" is not null and "sms_consents"."marketing_source_url" is not null));
--> statement-breakpoint
-- 3. `sms_consent_events`: which box an opt-in or opt-out was for. Null on a number change and on every row from
--    before the split; the kinds and their CHECK are unchanged.
ALTER TABLE "sms_consent_events" ADD COLUMN "box" text;
--> statement-breakpoint
ALTER TABLE "sms_consent_events" ADD CONSTRAINT "sms_consent_events_box" CHECK ("sms_consent_events"."box" is null or "sms_consent_events"."box" in ('program', 'marketing'));
