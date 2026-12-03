-- The replay-ready email's Session Highlights. One nullable column, nothing else (additive): every existing session reads
-- back exactly as it did, with no highlights. Staff write it from Cohort › Schedule › Attach Replay ("Highlights (one per
-- line)"), stored as a JSON array of strings. No default, no check: the action trims, splits and bounds the lines.
ALTER TABLE "sessions" ADD COLUMN "replay_highlights" jsonb;
