-- D-291: Revenue › Lead Magnets, first-party attribution for the five free skills. Additive only: three new tables, five
-- new nullable columns on `ai101_waitlist`, and the new tables' indexes. No existing column, constraint or row changes, and nothing
-- is dropped.
--
-- `lead_visitors`: one browser that opened a free-skill page, keyed by the random id the page keeps in localStorage. Its
-- `first_*` columns are the first touch (the UTM tags, `?src=`, the landing page and the referring host) and are written
-- once; a later visit moves only `last_seen_at`. `user_id` is set when an opt-in from that browser matches a learner.
-- No IP, user agent, name or email is stored here.
CREATE TABLE "lead_visitors" (
	"id" text PRIMARY KEY NOT NULL,
	"first_seen_at" bigint NOT NULL,
	"last_seen_at" bigint NOT NULL,
	"first_page" text NOT NULL,
	"first_utm_source" text,
	"first_utm_medium" text,
	"first_utm_campaign" text,
	"first_utm_content" text,
	"first_src" text,
	"first_referrer" text,
	"user_id" text,
	"linked_at" bigint,
	CONSTRAINT "lead_visitors_id_fmt" CHECK ("lead_visitors"."id" ~ '^[a-f0-9]{32}$')
);
--> statement-breakpoint
CREATE INDEX "lead_visitors_user_idx" ON "lead_visitors" USING btree ("user_id");
--> statement-breakpoint
-- `lead_visits`: one page view of a free-skill page, with that view's own tags. A reload by the same browser within 30
-- minutes is not a second row (routes/lead-magnets.ts). `day` is the program-zone (CT) calendar day.
CREATE TABLE "lead_visits" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" bigint NOT NULL,
	"day" text NOT NULL,
	"visitor_id" text NOT NULL,
	"page" text NOT NULL,
	"utm_source" text,
	"utm_medium" text,
	"utm_campaign" text,
	"utm_content" text,
	"src" text,
	"referrer" text,
	CONSTRAINT "lead_visits_day_fmt" CHECK ("lead_visits"."day" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
);
--> statement-breakpoint
CREATE INDEX "lead_visits_day_idx" ON "lead_visits" USING btree ("day");
--> statement-breakpoint
CREATE INDEX "lead_visits_visitor_idx" ON "lead_visits" USING btree ("visitor_id","at");
--> statement-breakpoint
-- `user_first_touch`: the first touch that brought a learner in, copied once from the opt-in that first carried one and
-- never overwritten.
CREATE TABLE "user_first_touch" (
	"user_id" text PRIMARY KEY NOT NULL,
	"visitor_id" text,
	"signup_id" text,
	"page" text,
	"utm_source" text,
	"utm_medium" text,
	"utm_campaign" text,
	"utm_content" text,
	"src" text,
	"first_seen_at" bigint,
	"recorded_at" bigint NOT NULL
);
--> statement-breakpoint
-- The opt-in's own first touch: the browser it came from and that browser's first tags (or, with no visitor on record,
-- the tags on the page the form was sent from). Null on every row before this migration.
ALTER TABLE "ai101_waitlist" ADD COLUMN "visitor_id" text;
--> statement-breakpoint
ALTER TABLE "ai101_waitlist" ADD COLUMN "utm_source" text;
--> statement-breakpoint
ALTER TABLE "ai101_waitlist" ADD COLUMN "utm_medium" text;
--> statement-breakpoint
ALTER TABLE "ai101_waitlist" ADD COLUMN "utm_campaign" text;
--> statement-breakpoint
ALTER TABLE "ai101_waitlist" ADD COLUMN "utm_content" text;
