-- 0053 Learner Insights (D-279). Additive only: three new tables, no change to any existing table.
-- learner_events: one row per meaningful learner action (closed list of names).
-- learner_time:   active seconds in five-minute buckets, per step and surface (the heartbeat).
-- video_watch:    merged watched spans per learner per video, so watching adds up across visits.
-- None of these is a Db record. audit_log is not touched. Retention: 400 days (jobs/prune-logs.ts).

CREATE TABLE IF NOT EXISTS "learner_events" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "at" bigint NOT NULL,                  -- epoch ms, set by the server
  "day" text NOT NULL,                   -- program day, America/Chicago, YYYY-MM-DD
  "user_id" text NOT NULL,
  "team_id" text,
  "cohort_id" text,
  "name" text NOT NULL,                  -- one of LEARNER_EVENT_NAMES (@ai/core), checked by the writer
  "module_id" text,
  "step_id" text,
  "target" text,                         -- the thing acted on (resource id, file name, session id, skill id)
  "route" text,                          -- route template, never a raw URL or query string
  "data" jsonb,                          -- small, name-specific
  CONSTRAINT "learner_events_day_fmt" CHECK ("day" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  CONSTRAINT "learner_events_name_len" CHECK (char_length("name") BETWEEN 1 AND 40),
  CONSTRAINT "learner_events_target_len" CHECK ("target" IS NULL OR char_length("target") <= 200),
  CONSTRAINT "learner_events_route_len" CHECK ("route" IS NULL OR char_length("route") <= 120),
  CONSTRAINT "learner_events_data_size" CHECK ("data" IS NULL OR pg_column_size("data") <= 1024)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "learner_events_user_at" ON "learner_events" ("user_id", "at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "learner_events_cohort_name_at" ON "learner_events" ("cohort_id", "name", "at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "learner_events_day" ON "learner_events" ("day");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "learner_time" (
  "user_id" text NOT NULL,
  "bucket" bigint NOT NULL,              -- epoch ms floored to 300000 (five minutes), server clock
  "module_id" text NOT NULL DEFAULT '',
  "step_id" text NOT NULL DEFAULT '',
  "surface" text NOT NULL,               -- one of LEARNER_SURFACES (@ai/core)
  "team_id" text,
  "cohort_id" text,
  "seconds" integer NOT NULL,            -- active seconds in this bucket for this key
  "watching" integer NOT NULL DEFAULT 0, -- of those, seconds with a course video or replay playing
  CONSTRAINT "learner_time_pk" PRIMARY KEY ("user_id", "bucket", "module_id", "step_id", "surface"),
  CONSTRAINT "learner_time_seconds" CHECK ("seconds" BETWEEN 1 AND 300),
  CONSTRAINT "learner_time_watching" CHECK ("watching" BETWEEN 0 AND "seconds")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "learner_time_cohort_bucket" ON "learner_time" ("cohort_id", "bucket");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "video_watch" (
  "user_id" text NOT NULL,
  "module_id" text NOT NULL,
  "video_id" text NOT NULL,
  "spans" jsonb NOT NULL DEFAULT '[]'::jsonb,  -- [[startS,endS],...] whole seconds, sorted, merged, at most 120
  "duration_s" integer NOT NULL,
  "watched_s" integer NOT NULL,                 -- the sum of spans
  "visits" integer NOT NULL DEFAULT 1,
  "last_visit" text,                            -- the client's per-mount id, to count a visit once
  "first_at" bigint NOT NULL,
  "last_at" bigint NOT NULL,
  "completed_at" bigint,                        -- first time watched_s / duration_s reached 0.9
  CONSTRAINT "video_watch_pk" PRIMARY KEY ("user_id", "module_id", "video_id"),
  CONSTRAINT "video_watch_duration" CHECK ("duration_s" BETWEEN 1 AND 86400),
  CONSTRAINT "video_watch_watched" CHECK ("watched_s" BETWEEN 0 AND "duration_s")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "video_watch_module_video" ON "video_watch" ("module_id", "video_id");
