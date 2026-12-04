-- D-279: CAN-SPAM opt-outs for non-transactional email (announcements and the weekly digest). Additive only: one new
-- table, nothing dropped, renamed or retyped, and no row written. One row per address that used an unsubscribe link or
-- its mail client's one-click unsubscribe (RFC 8058). The transport reads it before every non-transactional send;
-- account emails and receipts never read it.
CREATE TABLE IF NOT EXISTS "email_opt_outs" (
	"email" text PRIMARY KEY NOT NULL,
	"opted_out_at" bigint NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "email_opt_outs_source" CHECK ("email_opt_outs"."source" in ('link', 'one-click'))
);
