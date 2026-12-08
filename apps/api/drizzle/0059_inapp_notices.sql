-- D-293: in-app announcements. Additive only: two new tables, then one draft row. Nothing here publishes that
-- row (published_at stays null, status stays draft) and nothing sends email or text. A later publish is an admin
-- action, audited as announce.publish, and it still does not send a message.
CREATE TABLE "inapp_notices" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"sender_name" text NOT NULL,
	"cta_label" text,
	"cta_href" text,
	"audience" text NOT NULL,
	"cohort_id" text,
	"status" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	"published_at" bigint,
	"created_by" text,
	CONSTRAINT "inapp_notices_status" CHECK ("inapp_notices"."status" in ('draft', 'published')),
	CONSTRAINT "inapp_notices_audience" CHECK ("inapp_notices"."audience" in ('all', 'cohort')),
	CONSTRAINT "inapp_notices_cohort" CHECK (("inapp_notices"."audience" = 'all' and "inapp_notices"."cohort_id" is null) or ("inapp_notices"."audience" = 'cohort' and "inapp_notices"."cohort_id" is not null)),
	CONSTRAINT "inapp_notices_published" CHECK (("inapp_notices"."status" = 'draft' and "inapp_notices"."published_at" is null) or ("inapp_notices"."status" = 'published' and "inapp_notices"."published_at" is not null)),
	CONSTRAINT "inapp_notices_cta" CHECK (("inapp_notices"."cta_label" is null and "inapp_notices"."cta_href" is null) or ("inapp_notices"."cta_label" is not null and "inapp_notices"."cta_href" is not null))
);
--> statement-breakpoint
CREATE INDEX "inapp_notices_status_idx" ON "inapp_notices" USING btree ("status");
--> statement-breakpoint
CREATE TABLE "inapp_notice_state" (
	"notice_id" text NOT NULL,
	"user_id" text NOT NULL,
	"read_at" bigint,
	"banner_dismissed_at" bigint,
	CONSTRAINT "inapp_notice_state_notice_id_user_id_pk" PRIMARY KEY("notice_id","user_id")
);
--> statement-breakpoint
CREATE INDEX "inapp_notice_state_user_idx" ON "inapp_notice_state" USING btree ("user_id");
--> statement-breakpoint
-- The first announcement, unpublished. ON CONFLICT leaves a row that staff have already published alone.
INSERT INTO "inapp_notices" ("id", "title", "body", "sender_name", "cta_label", "cta_href", "audience", "cohort_id", "status", "created_at", "updated_at", "published_at", "created_by")
VALUES (
	'notice_add_mobile',
	'Add Your Mobile Number',
	'I want to make sure you never miss a live build or a reminder. Add your mobile number and check the text box so we can reach you by text. It takes 30 seconds.',
	'Connor Leiva',
	'Add My Number',
	'/learn/account',
	'all',
	NULL,
	'draft',
	1796752800000,
	1796752800000,
	NULL,
	NULL
)
ON CONFLICT ("id") DO NOTHING;
