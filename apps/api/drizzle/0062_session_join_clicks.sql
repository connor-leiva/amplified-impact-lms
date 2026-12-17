-- One tap of a session's short join link. Additive: a new table, nothing existing changes.
-- Append-only, the same rule as audit_log. TRUNCATE is not covered: the test harness empties every
-- table with it between tests, and only the database owner can run it.
CREATE TABLE "session_join_clicks" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" bigint NOT NULL,
	"session_id" text NOT NULL,
	"cohort_id" text NOT NULL,
	"user_id" text,
	"via" text NOT NULL,
	CONSTRAINT "session_join_clicks_via" CHECK ("session_join_clicks"."via" in ('session', 'token', 'anonymous')),
	CONSTRAINT "session_join_clicks_who" CHECK (("session_join_clicks"."via" = 'anonymous' and "session_join_clicks"."user_id" is null) or ("session_join_clicks"."via" in ('session', 'token') and "session_join_clicks"."user_id" is not null))
);
--> statement-breakpoint
CREATE INDEX "session_join_clicks_cohort_idx" ON "session_join_clicks" USING btree ("cohort_id","session_id");
--> statement-breakpoint
CREATE FUNCTION "session_join_clicks_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'session_join_clicks is append-only: % is not allowed', TG_OP USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "session_join_clicks_append_only" BEFORE UPDATE OR DELETE ON "session_join_clicks" FOR EACH STATEMENT EXECUTE FUNCTION "session_join_clicks_append_only"();
