# Learner Insights: Spec and Implementation Guide

**Product:** Amplified AI Accelerator LMS (learn.amplifiedimpact.io)
**Repo:** connor-leiva/amplified-impact-lms, TypeScript monorepo (`packages/core`, `apps/web`, `apps/api`)
**Grounded in:** `main` at commit `7c8dd89` (pulled December 3, 2026). File paths below are repo-relative.
**Owner approval:** Connor approved building all of it, Phase 1 and Phase 2, on December 3, 2026.
**Next migration number:** 0053. **Next decision number:** D-277 (take the next free number if it moved).

## How To Read This

This one document serves two readers.

- **Claude (claude.ai), making the admin mockup:** read Sections 1, 2, 3, 12, 13 and 18. Section 13 lists the exact existing mockup files and components the new screens must stay consistent with. Section 18 is your paste prompt.
- **Claude Code, building it:** read everything. Sections 4 to 11 are the data and API contract, Section 14 is the build plan (six PR-sized steps, each stops for Connor's OK), Section 19 is your paste prompt.

Where this spec says "must", it is a rule. Where it says "default", Connor can change it, but the build should not stop to ask.

## 1. Goals In Connor's Words

> "I need to have even more granular insight into what's happening with the cohort. Right now I can see who's logging in, submitting things, their overall progress, but I'd like to know things like where they're spending their time, how much of the videos they're watching, if they're even watching the videos, what things they don't click on at all, how much time they're spending in the LMS, etc., etc., etc."

Turned into six questions the admin side must answer, per learner and per cohort:

1. **Where do learners spend their time?** Time in the LMS overall, per day, per week and per step.
2. **Are they watching the videos, and how much?** Whether each learner started, how far they got across all visits, whether they finished.
3. **What do they never click?** Downloads (Kit and Vault), transcript, calendar add, path toggle, replay, skill guides.
4. **What did one learner actually do?** A readable timeline for a single person.
5. **Who is quiet?** A usage rollup of sign-ins, joins, skill opens and lesson plays.
6. **Where does the cohort stall?** A step heatmap across learners and weeks.

Non-goals for this build: third-party analytics (see Section 11), anything that changes billing, plans, roles or the agreement, learner-facing analytics, exports (CSV or otherwise), and email or Slack alerts from the data. Those can be follow-ups.

## 2. House Rules

These apply to this document, to the mockup, to the code, to every PR description and to every screen string. Claude Code must list them at the top of each PR description and confirm each one.

1. **No em dashes and no en dashes**, in copy, code comments, docs, commit messages and PR text. Use a period, comma, colon or the word "to".
2. **Title Case headings and labels.** Headings, tab names, column heads, buttons and tile labels are Title Case ("Video Completion", "Never Clicked"). Sentences and notes stay in sentence case.
3. **"AI Implementer," never "Operator."** The word "Operator" must not appear anywhere in new copy or code.
4. **Times show as MT / CT** through `fmt.mtCt` or `adminStamp` (`packages/core/src/time.ts`, `release.ts`). Never print a bare local time, never print UTC. Stored values are epoch milliseconds. The program day is America/Chicago, like `usage_daily`.
5. **Do not touch billing, Stripe, users, roles or tiers.** No edits to the billing code, the `users` table, role or permission definitions, or plan and tier logic. Reading `users` to join names is fine.
6. **`audit_log` is untouched.** No schema change, no new trigger, no reuse for analytics, no backfill. It stays append-only and staff and system only (D-157, migration 0015).
7. **Never edit `/agreement`** (`apps/web/src/legal/agreement.ts`). The Privacy Policy is also not edited by this build. Section 11 gives optional wording for Connor to decide on.
8. **The only test learner is `accelerator-test@amplifiedimpact.io`.** Use it for every live check. Never use a real learner's account, never impersonate a real learner to test, and never put real learner names, emails or teams in the mockup or in test fixtures (use the made-up sample names).
9. **Every PR stops for Connor's OK.** Open the PR, post the link and screenshots, and stop. Do not merge, do not start the next PR until Connor says go.
10. **Screenshots at 1280 and 390** for every new or changed screen, in the repo's existing screenshot pattern (Section 13).
11. **CI green** before asking for review: typecheck, lint, unit tests, API tests, e2e, axe (zero serious or critical), and the golden and December checks.
12. **Migrations are additive only.** New tables and indexes only. No column drops, no type changes, no edits to existing tables, no data rewrites.
13. **No pushes or PRs by the spec author.** This document does not authorize any live change on its own. Production changes (migration run, deploy) happen only after Connor approves the PR.

Repo rules from `CLAUDE.md` that also bind this work: business logic lives in `@ai/core` (pure, tested); tokens only (`var(--token)`, no raw colors or px outside the token file); icons only from `ICONS`; time only through `fmt.*`; copy exactly as the mockup has it; axe zero serious or critical; goldens are never hand-edited; one `DECISIONS.md` entry per phase.

## 3. Summary Of The Design

| Piece | What it is | Phase |
|---|---|---|
| Insights tab | New Cohort tab with six views (Videos, Steps, Time, People, Never Clicked, Usage) | PR 1, filled in by PRs 3 to 6 |
| `learner_events` | Closed-list event log, one row per meaningful action | PR 2 |
| `learner_time` | Five-minute buckets of active seconds per step and surface (the heartbeat) | PR 2 (table), PR 5 (client) |
| `video_watch` | Per-learner, per-video merged watched spans, so partial watching adds up across visits | PR 2 (table), PR 4 (client) |
| `lesson_play` wired | The existing `usage_daily` kind that is never counted today, now counted | PR 2 |
| Per-user downloads | Server-side `download_vault` and `download_module_file` events | PR 2 |
| Client instrumentation | Page views, transcript, calendar, path toggle, kit actions, replay | PR 3 |
| Learner timeline | One person's activity, as a drawer and as a tab on the person page | PR 6 |

All data is first-party, in the existing Postgres, written by the existing API. No new vendor, no new cookie, no new script.

## 4. What Exists Today

### 4.1 Captured Today

| What | Where | Notes |
|---|---|---|
| Video progress | Table `video_progress` (`apps/api/src/db/schema.ts` L224, D-191). PK (`user_id`, `module_id`, `video_id`); columns `max_pct`, `last_position_s`, `updated_at`. Written by the core mutation `saveVideoProgress` (`packages/core/src/mutations.ts` L389). Type `VideoProgress` (`packages/core/src/types.ts` L103). | Only the single best percentage is kept. |
| Video watched fraction | `packages/core/src/video.ts` (`mergeSpans`, `watchedFraction` L192, `GAP_S = 1.25`). Client use in `apps/web/src/routes/learn/Video.tsx` L88 to L169 and `routes/learn/step-page/StepPageRoute.tsx` L159, `routes/learn/Step.tsx` L99. | Spans live only in the component for one visit. Saves throttle at 10 s and force on pause, `visibilitychange` hidden and `pagehide`. |
| Daily usage | Table `usage_daily` (migration 0020, D-166; `schema.ts` L848). PK (`day`, `user_id`, `kind`). Kinds `sign_in`, `lesson_play`, `guide_view`, `session_join` (`packages/core/src/console-usage.ts` L156). Writer `apps/api/src/lib/usage.ts` `recordUsage`; it skips `req.masquerade` and non-learners. Program day is America/Chicago. | `lesson_play` is allowed by the CHECK but never written. |
| Skill opens | Table `skill_opens_daily` (migration 0050, D-268; `schema.ts` L865). Writer in `apps/api/src/routes/skill-guides.ts`. | Per day, per skill. |
| Last active | `users.last`, set by `markActive` in `apps/api/src/auth/sessions.ts` on sign-in and about once a day on session roll. | Not a live activity signal. |
| Learner preferences | Table `learner_prefs` (D-190; keys `path`, `acc:...`, `lms-tour-seen`, `week0-done`). Written by `setPref` (`mutations.ts` L346). | The path choice is stored, but not when it changed. |
| Progress and checks | Tables `progress`, `checklist_state` (`schema.ts` L111, L117); `toggleStep` (`mutations.ts` L258). | Has `checked_at`. Unchecks lose history. |
| Submissions and seat cards | `submissions` (L184), `team_seat_cards` (L211). | Timestamps usable on the timeline. |
| Downloads | `resources.dl` is one global counter (`downloadResource`, `mutations.ts` L558), called from the Vault click in `apps/web/src/routes/portal/Vault.tsx`. | No per-user record. |
| File routes | `apps/api/src/routes/files.ts`: `GET /api/files/resource/:id`, `/api/files/module/:moduleId/:fileName`, `/api/files/course/uploads/:yyyy/:mm/:file` (course video, range requests). | They deliberately do not count (to avoid double counting). |
| Live event stream | `apps/api/src/routes/events.ts` `GET /api/events` (SSE, "changed" only, 25 s keepalive). | The keepalive is not analytics. |
| Marketing analytics | GA4 `G-TSQ5YB5BCP` and Meta Pixel, only on the www host (`apps/web/public/analytics.js`, D-155). | Never loaded in the learn app or admin. Keep it that way. |

### 4.2 What Staff See Today

- **Cohort area** (`apps/web/src/routes/admin/areas/CohortArea.tsx`, tabs in `apps/web/src/shell/admin/adminNav.ts` L124 to L140): Overview, Schedule, People, Submissions, Community, Announcements, Settings. People is `apps/web/src/routes/admin/Learners.tsx`.
- **Per-person page** (`apps/web/src/routes/console/User.tsx`, address `/admin/people/:userId`): orders, progress, emails sent, activity.
- **Revenue, Usage** (`apps/web/src/routes/console/Usage.tsx`, `usage.vm.ts`, API `apps/api/src/console/email-usage.ts`): sign-ins, joins, guide views. The "Lesson plays" tiles show "Unavailable" because `email-usage.ts` returns `lessonPlays: null` at L308 and L319.
- **Staff snapshot:** `scopeForStaff` (`packages/core/src/scope.ts` L389) keeps `users`, `progress` and `videoProgress` only for staff with the `viewLearners` permission. `redactTeammate` (L153) strips `videoProgress` from teammates' views of each other.

### 4.3 The Gaps

1. No time-in-LMS signal of any kind.
2. Video percent is per visit. Watching half today and half tomorrow can still read about 50 percent (the span-merge gap).
3. `lesson_play` is never counted.
4. No per-user downloads. No record of transcript opens, calendar adds, page views, path toggles, kit actions or replay plays.
5. No view that answers "which things does nobody click."
6. No per-learner timeline.

## 5. Data Model

All new tables are **not Db records** (they are not in the snapshot), like `usage_daily` and `skill_opens_daily`. That keeps the December golden and `apps/api/test/december.test.ts` unchanged. Register each one in `apps/api/src/db/schema.test.ts` the way `usage_daily` and `skill_opens_daily` are registered (table list, column list, units, PK, index pins). Use the `ts()` helper (bigint epoch ms) from `schema.ts`.

### 5.1 Migration 0053: `0053_learner_insights.sql`

File: `apps/api/drizzle/0053_learner_insights.sql`. Also add the journal entry (`apps/api/drizzle/meta/_journal.json`, idx 53, version "7", `when` greater than 1797600000000, tag `0053_learner_insights`, breakpoints true) and the snapshot file the way 0052 did. Style follows 0052: header comment explaining what and why, `CREATE TABLE IF NOT EXISTS`, constraints named, `CREATE INDEX IF NOT EXISTS`.

```sql
-- 0053 Learner Insights (D-277). Additive only: three new tables, no change to any existing table.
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
  "data" jsonb,                          -- small, name-specific (Section 6)
  CONSTRAINT "learner_events_day_fmt" CHECK ("day" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  CONSTRAINT "learner_events_name_len" CHECK (char_length("name") BETWEEN 1 AND 40),
  CONSTRAINT "learner_events_target_len" CHECK ("target" IS NULL OR char_length("target") <= 200),
  CONSTRAINT "learner_events_route_len" CHECK ("route" IS NULL OR char_length("route") <= 120),
  CONSTRAINT "learner_events_data_size" CHECK ("data" IS NULL OR pg_column_size("data") <= 1024)
);
CREATE INDEX IF NOT EXISTS "learner_events_user_at" ON "learner_events" ("user_id", "at");
CREATE INDEX IF NOT EXISTS "learner_events_cohort_name_at" ON "learner_events" ("cohort_id", "name", "at");
CREATE INDEX IF NOT EXISTS "learner_events_day" ON "learner_events" ("day");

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
CREATE INDEX IF NOT EXISTS "learner_time_cohort_bucket" ON "learner_time" ("cohort_id", "bucket");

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
CREATE INDEX IF NOT EXISTS "video_watch_module_video" ON "video_watch" ("module_id", "video_id");
```

Notes for the builder:

- `learner_events` has **no append-only trigger** (unlike `audit_log`), because the retention job must delete old rows. The writer never updates a row.
- Names are validated in code against a closed list in `packages/core/src/learner-events.ts` (`LEARNER_EVENT_NAMES`, with the subset `CLIENT_EVENT_NAMES` that browsers may send). The DB only checks length, so adding a name later needs no migration.
- `LEARNER_SURFACES` (same file): `home`, `week`, `step`, `intake`, `stack`, `schedule`, `community`, `skills`, `skill`, `account`, `team`, `vault`, `hire`, `replay`, `other`. The `learner_time` table has no CHECK on surface for the same reason.
- The `team_id` and `cohort_id` columns are copied at write time so a later team move does not rewrite history. Use the same cohort lookup the files route uses for the viewer.
- Add Drizzle table definitions in `apps/api/src/db/schema.ts` next to `usageDaily` and `skillOpensDaily`. Do not touch `apps/api/src/db/codec.ts` or `io.ts` (these tables are not Db records).
- `video_progress` stays exactly as is. It remains the floor for old history and for the checklist auto-check.

### 5.2 Core Types And Pure Logic (`packages/core`)

- `src/learner-events.ts` (new): `LEARNER_EVENT_NAMES`, `CLIENT_EVENT_NAMES`, `LEARNER_SURFACES`, `LearnerEvent` and `PulseBody` types, `validatePulse(body, ctx)` (pure: names, lengths, counts, module ids known, clamps `s` and `w`), `bucketOf(ms)` (floor to 300000), `INSIGHT_TARGETS` (the registry of "things worth clicking", Section 12.6), `SESSION_GAP_MS` (30 minutes, used to split visits on the timeline), and the pure idle rules from Section 7.
- `src/video.ts` (extend): export `unionSpans(a, b, gapS)` (reuse `mergeSpans`), `spansSeconds(spans)`, `capSpans(spans, max = 120)` (when over the cap, merge the smallest gaps first; never lose watched time), `watchedPct(spans, durationS)`.
- `src/cohort-insights.ts` (new): the view-models for all six views, pure functions over rows plus the roster. Inputs are plain arrays so the API route and the fixture build share them. Uses `rosterLearners` and `rosterTeams` from `src/cohort-roster.ts` (D-202, D-267).
- `src/console-usage.ts`: no type change needed (`lessonPlays` is already `number | null`).

Unit tests live beside them in `packages/core/test/` (`learner-events.test.ts`, `video-spans.test.ts`, `cohort-insights.test.ts`).

### 5.3 Wiring `lesson_play`

- No schema change. The `usage_daily` CHECK already allows `lesson_play`.
- Write it in the new `POST /api/learn/watch` handler (Section 9) the first time a visit reaches the server with a new `visit` id for that video (compare to `video_watch.last_visit`): call `recordUsage(db, req, 'lesson_play')` once, increment `visits`, write the `video_play` event.
- Change `apps/api/src/console/email-usage.ts` (L308 and L319) to return the real count (sum of `usage_daily` rows where `kind = 'lesson_play'`, same range logic as the other kinds) instead of `null`. Keep the type as `number | null`. Update `usage.vm.ts` only if "Unavailable" is hard-coded for the null case; add one line of copy under the tiles: "Lesson plays are counted from {date, MT / CT}." The earlier days honestly stay at zero.
- This touches the Usage screen, which sits under Revenue in the nav. It does not touch billing code. Call this out in the PR description.

### 5.4 The Video Span-Merge Fix Across Visits

**Problem:** `Video.tsx` keeps the watched spans in component state for one visit, so only the best single-visit percentage reaches `video_progress.max_pct`.

**Fix:**

1. The client keeps computing spans locally (existing code), and on its normal save cadence (10 s while playing, forced on pause, hidden, pagehide, unmount) sends **this visit's merged spans** to `POST /api/learn/watch` with `{ moduleId, videoId, durationS, spans, visit }`.
2. The server, in one transaction: loads the `video_watch` row (or creates it), unions the posted spans with the stored spans (`unionSpans`, gap 1 second), caps at 120 intervals, recomputes `watched_s`, sets `last_at`, sets `completed_at` once when `watched_s / duration_s >= 0.9` (the same threshold the checklist auto-check uses: import it from `video.ts`, do not hard-code a second 0.9), and returns `{ pct, completed }`. The operation is idempotent: posting the same spans twice changes nothing.
3. If `durationS` differs from the stored `duration_s` by more than 2 seconds, treat the video as replaced: reset `spans`, keep the old `video_progress` floor, set the new duration.
4. The client then calls the existing `saveVideoProgress` mutation with `max(localPct, serverPct)`, but only when that value rose by at least 1 point or on pause, hidden, pagehide and unmount. Checklist auto-check logic in core stays exactly as it is, so a learner who watches 60 percent today and 35 percent tomorrow now crosses 90 percent only when the union really does.
5. Request budget: while a video plays, one `watch` request per 10 seconds, plus at most one `saveVideoProgress` call when the pct rose. Raise the interval to 15 seconds if API tests show load concerns.
6. **History:** no backfill. Rows exist only from ship day. The admin table shows `max(video_progress.max_pct, video_watch.watched_s / duration_s)` and a one-line note: "Before {ship date, MT / CT}, only the longest single visit is known."
7. The tour video (`routes/learn/tour/Tour.tsx`) has no progress saving and stays untracked for watch percent.

## 6. Event List

Server-side events are authoritative and cannot be forged by a browser. Client events come through `POST /api/learn/pulse` and are limited to `CLIENT_EVENT_NAMES`.

| Event name | Source | Fired when | Target | `data` |
|---|---|---|---|---|
| `page_view` | client | A learner route is entered (`learnerRoutes` in `apps/web/src/routes/learn/routes.tsx`). Deduped: same route key within 30 s is ignored. | none | none (module and step go in the columns) |
| `video_play` | server | `/api/learn/watch` sees a new `visit` id | video id | `{ path: 'claude' or 'chatgpt' }` |
| `video_complete` | server | `completed_at` first set | video id | `{ watchedS, durationS }` |
| `transcript_open` | client | Transcript button in `Video.tsx` (about L260) | video id | none |
| `transcript_copy` | client | Copy action inside the transcript | video id | none |
| `path_switch` | client | Path toggle in `Step.tsx` L92 or `StepPageRoute.tsx` L78 | none | `{ from, to }` |
| `calendar_add` | client | Google, Outlook, .ics or add-all (`apps/web/src/components/calendar-links.ts`, `routes/learn/ics.ts`, `lms-v3/SchedulePage.tsx`) | session id | `{ how: 'google' or 'outlook' or 'ics' or 'all' }` |
| `kit_action` | client | Kit rows in `routes/learn/lms-v3/Kit.tsx` (open, copy prompt) | kit item id | `{ act: 'open' or 'copy' }` |
| `replay_play` | client | A session replay starts playing | session id | none |
| `tour_open` | client | The LMS tour opens (`routes/learn/tour/Tour.tsx`) | none | none |
| `download_vault` | server | `GET /api/files/resource/:id` succeeds for a learner | resource id | none |
| `download_module_file` | server | `GET /api/files/module/:moduleId/:fileName` succeeds for a learner | file name | none |
| `session_join` | server | Beside the existing `recordUsage('session_join')` in `apps/api/src/routes/join.ts` | session id | none |
| `skill_open` | server | Beside the existing skill open count in `routes/skill-guides.ts` | skill id | none |

Deliberately **not** events, because a timestamp already exists and the timeline reads it from there: step checks (`checklist_state.checked_at`), turn-ins (`submissions`), seat cards (`team_seat_cards`), intake submits, sign-ins (`usage_daily`, `users.last`). Course video range requests (`/api/files/course/uploads/...`) are not events either, since one play makes many requests.

Rules for every event:

- Learners only, never staff, never a masquerade, never preview or fixture (Section 8).
- The server stamps `at`, `day`, `team_id` and `cohort_id`. It never trusts a client time.
- `route` is the route template (for example `/learn/week/:week/step/:step`), never a raw URL or query string.
- Unknown names, over-long fields and bad module ids are dropped silently (the response is still 204) and counted in a log line, not an error.

## 7. Heartbeat And Idle Rules

The heartbeat measures **active** time, in whole seconds, on the learner side, and posts it in batches. Implement it as one small module, `apps/web/src/shell/learner/useActivePulse.ts`, mounted once in the learner shell (`apps/web/src/shell/learner/`), with its pure rules in `packages/core/src/learner-events.ts` so they are unit-testable.

**Active means all of these are true:**

1. `document.visibilityState === 'visible'`.
2. `document.hasFocus()` is true.
3. There was input in the last **90 seconds** (pointer move or down, key down, scroll, wheel, touch start; listen once on `window`, passive, with pointer move sampled at most once per second), **or** a course video or replay is playing and its `currentTime` advanced in the last 30 seconds.

**Counting:** a 1-second tick adds one second to the current key (`surface`, `module`, `step`) while active. The key changes on navigation. When idle, counting stops immediately and does not back-fill; it resumes on the next input. A tab that is hidden stops counting at once.

**Posting:**

- Flush every **60 seconds** while there is anything to send, and on `visibilitychange` to hidden, on `pagehide`, and when the key changes after more than 10 accumulated seconds. On hide and pagehide use `navigator.sendBeacon` with a `Blob` of type `application/json` (same origin, so no preflight); fall back to `fetch(..., { keepalive: true })`. Confirm that `requireJsonSameOrigin` accepts the beacon's headers; if not, adjust the client, not the guard.
- The queue is in memory only (no `localStorage`), capped at 50 items; drop the oldest when full.
- One request per flush carries both the time items and the queued client events (`/api/learn/pulse`).

**Server guards (the server never trusts the client's clock or its arithmetic):**

- The bucket is `floor(serverNow / 300000) * 300000`.
- Each item `s` is clamped to 120 seconds, `w` to `s`. At most 8 time items and 20 events per request.
- A user's accepted seconds are also capped at 150 per rolling real minute (keep a small in-memory map per process; losing it on restart is fine).
- Upsert on the PK: `seconds = LEAST(300, learner_time.seconds + excluded.seconds)`, `watching = LEAST(seconds, ...)`.
- Rate limit: 6 requests per minute per user on `/api/learn/pulse`, 12 per minute per user on `/api/learn/watch`, using the app's existing rate-limit setup.

**Sessions (display only):** the timeline and the Time view split a person's activity into visits when two active buckets are more than `SESSION_GAP_MS` (30 minutes) apart. Nothing stores a session id.

## 8. Masquerade, Staff, Preview And Test-Account Rules

This is the part most likely to go wrong, so it is explicit.

**Who is recorded:** learners (`users.kind = 'learner'`) on a plan that opens the course (the tour's rule), using their own real session. Skill-only buyers are not instrumented in v1.

**Who is never recorded:**

- **A masquerade** (`req.masquerade`). The global write block (`masqueradeWriteBlock`, `apps/api/src/auth/masquerade.ts`) answers 403 to any non-allowlisted write and **writes an audit row for the blocked attempt** (`refuseForMasquerade`). A heartbeat every minute would spam `audit_log`. So defend twice:
  1. **Client:** reuse the exact gate in `apps/web/src/shell/learner/useLearnerPrefs.ts` (L24 to L45: "may this tab store a choice through the API: http mode, a real person, no masquerade"). Export that predicate and use it for the pulse and watch calls. Also skip when `local` (staff preview tab), when `isFixture` (`apps/web/src/data/boot`), and when `vm.mark.disabled`.
  2. **Server:** the two new POST routes are listed in a new constant `MASQUERADE_QUIET_WRITES` in `packages/core/src/console-masquerade.ts`, which `masqueradeVerdict` treats as `allow`, and each handler returns 204 and writes nothing when `req.masquerade` is set. This is a deliberate, small change to the masquerade spec's "only three writes" list (`MASQUERADE_ALLOWLIST`); update `packages/core/test/console-masquerade.test.ts` accordingly and say so in the PR description. If Connor prefers not to touch that file, the fallback is client-only suppression, which is acceptable but means a stale client could add blocked-attempt audit rows.
- **Staff** acting as themselves (they have no learner role; the routes require a learner).
- **Preview and fixture tabs.**
- **The `/api/files/...` handlers** must skip the download events when `req.masquerade` is set (they are already `skip` in `MASQUERADE_GET_WRITES`), when the user is staff, and on HEAD or conditional requests.

**Test accounts:** events from `users.is_test` accounts are recorded (so Claude Code can verify end to end with `accelerator-test@amplifiedimpact.io`, the only test learner), but every admin view excludes them by default through the roster rule (`rosterLearners`, D-202 and D-267). The Insights header has a "Show Test Accounts" switch, off by default, so Connor can see the test learner's data when verifying. Utah Life access-group members who are in no cohort count nowhere (the same roster rule).

## 9. API Contract

### 9.1 Learner Write Routes

Both: `requireSession` (learner), `requireJsonSameOrigin` (`apps/api/src/auth/guard.ts` L256), body size limit 16 KB, registered in a new file `apps/api/src/routes/learner-insights.ts` (register it where `files.ts` and `skill-guides.ts` are registered). Always answer 204 for a valid `pulse` request, and 200 with a body for `watch`.

- `POST /api/learn/pulse`
  Body: `{ time: [{ m?: string, s?: string, surface: string, sec: number, w: number }], events: [{ name: string, m?: string, s?: string, target?: string, route?: string, data?: object }] }`
  Effects: validate through `validatePulse`; upsert `learner_time`; insert `learner_events`.
- `POST /api/learn/watch`
  Body: `{ moduleId: string, videoId: string, durationS: number, spans: [number, number][], visit: string }`
  Access check: the learner may open that module (same predicates `saveVideoProgress` relies on; reuse, do not copy).
  Response: `{ pct: number, completed: boolean }`.
  Effects: Section 5.4, plus `lesson_play` and `video_play` on a new visit.

### 9.2 Server-Side Hooks

- `apps/api/src/routes/files.ts`: after the access check succeeds in the resource and module handlers, call `recordLearnerEvent(...)`. Do not change what the handlers send, and do not start incrementing `resources.dl` there.
- `apps/api/src/routes/join.ts` and `apps/api/src/routes/skill-guides.ts`: one added call beside the existing `recordUsage` and skill-open writes.
- `apps/api/src/lib/learner-events.ts` (new): `recordLearnerEvent(db, req, event)` and `recordLearnerTime(...)`. They share the learner-only, no-masquerade and not-staff checks that `lib/usage.ts` `recordUsage` already has. Failures are logged and swallowed (analytics must never break a download or a join).

### 9.3 Admin Read Routes

New file `apps/api/src/console/insights.ts`, registered with the other console routes. Guard: the same guard and capability pair as `GET /api/console/users` (`console/guard.ts`, `users.read`) **plus** the staff `viewLearners` permission, so the people who see Learners see Insights. Do not add a new Console capability or role. All GET, all read-only, all cohort-scoped by `:cohortId`.

| Route | Returns |
|---|---|
| `GET /api/console/insights/:cohortId/summary` | The four header tiles' numbers and the tracking start dates |
| `GET /api/console/insights/:cohortId/videos` | Per video and per learner watched rows |
| `GET /api/console/insights/:cohortId/steps` | Heatmap cells |
| `GET /api/console/insights/:cohortId/time?range=7d or 30d or cohort` | Time per step, per surface, per day |
| `GET /api/console/insights/:cohortId/people` | One row per learner |
| `GET /api/console/insights/:cohortId/clicks` | Per tracked target counts and who never |
| `GET /api/console/insights/:cohortId/usage?range=` | Usage rollup |
| `GET /api/console/insights/user/:userId/timeline?before=&kinds=&week=` | One person's timeline, newest first, paged by 100 |

A short cache (30 seconds, in memory, per cohort and view) is allowed. Response shapes are the `cohort-insights.ts` view-model outputs, typed in core and shared with the web client. The web client adds `insights.*` methods to the console data client (`apps/web/src/data/console.ts`) and a fixture implementation for the mockup-parity build.

Every view model must tolerate: no learners, no events yet, a learner with no cohort data, a video with no duration, a removed step.

## 10. Retention And Performance Budget

**Retention:** 400 days, matching `usage_daily`. Extend `pruneEmailAndUsage` in `apps/api/src/jobs/prune-logs.ts` (scheduled in `apps/api/src/jobs/scheduler.ts` around L635) to delete `learner_events` by `day`, `learner_time` by `bucket`, and `video_watch` by `last_at`, all older than 400 days. Never touch `audit_log`. Test with a fixed clock (`apps/api/src/lib/clock`).

**Budget (must hold, add a test or a documented measurement for each):**

| Item | Budget |
|---|---|
| Client writes | One `pulse` per minute per active tab at most, plus one `watch` per 10 s while a video plays. No per-second or per-scroll request. |
| Client weight | Under 3 KB gzipped added to the learner bundle; no new dependency; passive listeners. |
| Row volume | About 12 `learner_time` rows per active learner-hour at most (one per step per five minutes); a 100-learner cohort stays well under 100,000 rows a month. |
| Request cost | Each write route does at most 3 statements (one upsert, one insert, one lookup). No table scans on the write path. |
| Admin reads | Every query uses an index listed in 5.1; no view takes more than 500 ms on a 200-learner, 10-week fixture; pagination on the timeline. |
| Failure | Any analytics failure is swallowed on the learner side and the server never returns an error that the UI shows. |

## 11. Privacy Notes

- **Who is tracked:** paying team members. Staff-only visibility: Insights needs `viewLearners`. Teammates never see each other's data (`redactTeammate` keeps stripping `videoProgress`; the new tables are never part of any learner snapshot or learner API).
- **What the policy says today:** the Privacy Policy (`apps/web/src/legal/content.ts`, `PRIVACY`, section 2 "Information Collected Automatically") already lists "Platform activity, such as logins, lessons viewed, progress, and completion" and "Usage information, such as pages viewed, links clicked...". Time spent and video watch time are within that language. No policy change is required to ship.
- **The agreement:** `/agreement` (version 2026-11-23, section 7 "Your Data") refers to "the account details, progress and support messages our Privacy Policy describes." It does not mention tracking and must **not be edited** by this work.
- **Welcome page, welcome email and tour** say nothing about tracking. That is a decision for Connor, not part of this build.
- **Optional wording for Connor to decide (not applied):** add to the Privacy Policy section 2: "Time spent in the course and how much of each video you watch, so we can support you and improve the program." If he agrees, it is a separate, approved change.
- **Minimisation:** no free text, no keystrokes, no scroll positions, no URLs or query strings, no IP or user agent stored in the new tables, no cross-site identifiers. Payload is small and typed.
- **Third-party analytics (flagged option only):** PostHog or similar would give funnels and session replay faster but sends learner behavior to a vendor, needs consent language and a policy change, and adds weight. Not recommended. GA4 and the Meta Pixel must stay on the www host only.
- **Account deletion:** if a routine exists that removes a deleted learner's `video_progress` and `usage_daily` rows, add the three new tables to it (this only adds deletes for new tables). If no such routine exists, retention is the only deletion path and the PR must say so.

## 12. Admin Screens

### 12.1 Placement And Shared Behavior

- **Where:** a new **Insights** tab in the Cohort area, between Submissions and Community: Overview, Schedule, People, Submissions, **Insights**, Community, Announcements, Settings. Address `/admin/cohort/:cohortId/insights`. Register in `apps/web/src/shell/admin/adminNav.ts` (cohort `tabs`; if `was` is required use `'learners'`), `apps/web/src/shell/admin/addresses.ts` only if the tab needs an old-address mapping, `apps/web/src/router.tsx` (cohort children), and `apps/web/src/routes/admin/areas/area.vm.ts` (no count on this tab). Visible only to staff with `viewLearners`.
- **Sub-views** use a segmented control (the `Tabs` primitive as used for Cohort > Submissions' `?view=`): **Videos**, **Steps**, **Time**, **People**, **Never Clicked**, **Usage**. Address param `?view=videos|steps|time|people|clicks|usage`; default `videos`.
- **Header:** `PageHead` with the cohort name and a muted note "Tracking started {date, MT / CT}" (the earliest `learner_events` or `learner_time` row; "Not started yet" if none). Filter row on the right: **Range** (Last 7 Days, Last 30 Days, Whole Cohort), **Show Test Accounts** switch (off).
- **Summary strip** (four `Stat` tiles above the views, each a link):
  1. **Active This Week**: learners with any active time or event in the last 7 days, "n of N". Opens People filtered to active.
  2. **Video Watched**: average of each learner's mean watched percent. Opens Videos, By Learner.
  3. **Time Per Learner**: median active minutes per learner in the range. Opens Time.
  4. **Quiet Learners**: learners with no activity in 7 days. Opens People filtered to quiet.
- **Rule: every number opens the list it counts** (`ADMIN-RESTRUCTURE-SPEC.md` section 4). Every figure is wrapped in a link or button and carries `data-number`. Tile and cell links change `?view=` and filter params. Add all six views to the `SCREENS` list in `compliance/tests/e2e/admin-numbers.spec.ts`.
- **Counts** use the one roster rule: test accounts out (unless the switch is on), Utah Life access-group members in no cohort count, "N" is the cohort's roster learners, never `Cohort.enrolled`.
- **Times** print `MT / CT` (`fmt.mtCt` or `adminStamp`). Durations print as "42 min" or "1 h 5 min".
- **Status never by color alone:** cells and pills carry a word or glyph (Done, Partial, Opened, Not Started), using the `Status` and `Pill` tones (`ok`, `info`, `warn`, `off`, `neutral`).
- **At 390 px:** tables follow the repo's existing mobile table behavior (`Table` hides columns marked `hide`, rows open a drawer). The heatmap scrolls horizontally inside a card with a sticky first column.
- **Loading** uses `Skel`; **errors** use `ErrorState` with a Retry button; both exist in `apps/web/src/components/r2/kit.tsx`.
- **Sample data in the mockup** is made up: Northline Realty, Sample Team and invented learner names, each marked "(made up)" the way the existing mockup does. No real learners.

### 12.2 Videos (Video Completion)

**Question answered:** Are they watching, and how much?

Segmented switch inside the view: **By Video** (default) and **By Learner**.

**By Video** columns:

| Column | Content |
|---|---|
| Video | `Two`: title; sub-line "Week 1, Step 2, Claude Path" |
| Started | "n of N", link to the drawer filtered to Started |
| Finished | "n of N" (watched 90 percent or more), link |
| Median Watched | percent, with a `PBar` |
| Not Started | n, link (drawer filtered to Not Started) |
| Last Watched | `MT / CT` stamp of the most recent play in the cohort |

Row click opens a **Drawer**: one row per learner: Learner, Team, Watched (percent with `PBar`), Furthest Point (m:ss), Visits, Last Watched, Status pill (Finished, Partial, Not Started).

**By Learner** columns: Learner, Team, Videos Started ("x of y"), Videos Finished, Average Watched (percent), Last Watched. Row click opens the learner drawer (Section 12.7).

**Filters:** Week (Sel), Path (All, Claude, ChatGPT), Status (All, Not Started, Partial, Finished), Find (learner or team). **Sort:** any column; default By Video sorts by Not Started descending, By Learner by Average Watched ascending.

**Footnote (muted `.me` note):** "Watched is the share of the video played, added up across visits. Before {ship date, MT / CT}, only the longest single visit is known."

**Empty states:** no videos in the open weeks: "No videos are open yet. They show here when week 1 opens." No plays at all: "No one has pressed play yet." A filter with no result: "Nothing matches these filters." with a Clear Filters button.

### 12.3 Steps (Step Heatmap)

**Question answered:** Where does the cohort stall?

Matrix: **rows** are learners (switch to **Teams**), **columns** are steps grouped under week headers. Each cell is a small square with a glyph and a word in its accessible name:

| State | Meaning | Glyph |
|---|---|---|
| Done | Step verified or all checks done | check |
| Partial | Some checks, or a video started, or active time on the step | half dot |
| Opened | Viewed only | dot |
| Not Started | Nothing | dash |
| Locked | The week is not open yet | lock |

(Before PR 3 ships events and PR 5 ships time, Partial comes from checks and video rows only, and Opened is hidden.)

Column head shows the step's "% Done" as a link that opens People filtered to who has not finished it. Cell click opens the learner drawer scrolled to that step. Sticky first column and sticky header.

**Filters:** Week, Team (Find), State (highlight one state, dim the others). **Sort rows:** Last Active (default, newest first), Name, Progress. **Empty:** "No learners in this cohort yet." / "No steps are open yet."

### 12.4 Time (Time Per Step)

**Question answered:** Where does time go?

Top: a small bar chart (`Bar`) of **Active Minutes By Day** for the range, with program days (America/Chicago) labeled.

Table, rows are steps (grouped by week):

| Column | Content |
|---|---|
| Step | `Two`: title; sub-line week |
| Learners | n with any time on the step, link (opens People filtered) |
| Median Time | per learner who spent time |
| Total Time | sum |
| Longest | the single longest learner time |
| Never Opened | n, link |

Second table under it: **By Surface** (Step, Week Page, Schedule, Kit, Vault, Skills, Community, Replay, Team, Account, Other) with Learners, Median Time, Total Time. Time with a video playing is shown as an "of which watching" sub-figure.

**Filters:** Range, Week, Surface. **Sort:** any column; default Total Time descending.

**Footnote:** "Time counts only while the page is open, in focus and in use. Idle time after 90 seconds is not counted."

**Empty states:** before tracking starts: "Time starts showing once learners use the LMS after {date, MT / CT}." No data in range: "No active time in this range."

### 12.5 People (Per Learner)

**Question answered:** Who is engaged, who is quiet?

| Column | Content |
|---|---|
| Learner | name, with team under it (`Two`) |
| Last Active | `MT / CT` stamp, "Never" if none |
| Time In Range | active minutes |
| Time Total | active minutes since tracking started |
| Videos | "x of y finished" |
| Steps Done | "x of y" |
| Clicked | "x of y" tracked things (Section 12.6), link to the learner drawer |

Row click opens the learner drawer (12.7). **Filters:** Find, Team, chips **Quiet** (no activity in 7 days) and **Needs Attention** (video average under 25 percent in an open week). **Sort:** any column; default Last Active ascending (quietest first). Hide Time Total and Clicked at 390.

**Empty:** "No learners in this cohort yet."

### 12.6 Never Clicked

**Question answered:** What does nobody use?

Rows come from the `INSIGHT_TARGETS` registry in `packages/core/src/learner-events.ts`: one entry per thing worth clicking, with `id`, `label`, `kind`, `where`, `event` and a target match. Initial registry: each week's transcript, the path toggle, each Kit item, each week file download, each Vault resource, Add To Calendar (per session), Replay (per session), Skill Guides, the LMS Tour. Keep the registry in code so adding one is a one-line change.

| Column | Content |
|---|---|
| Thing | `Two`: label; sub-line where it lives ("Week 2, Step 1") |
| Kind | Download, Transcript, Calendar, Path Toggle, Kit, Replay, Skill Guide, Tour |
| Clicked By | "n of N", link opens the drawer with those who did |
| Never Clicked | n, link opens the drawer with those who never did |
| First Clicked | `MT / CT` |
| Last Clicked | `MT / CT` |

The drawer lists learner, team, last active and a Status pill (Clicked, Never). **Filters:** Kind (Sel), Week. **Sort:** default Clicked By ascending (least used first). Only items whose week is open appear.

**Footnote:** "Counts start {date, MT / CT}. Downloads and join clicks are counted on the server, the rest in the browser."

**Empty:** before events exist: "Clicks show here once learners use the course after {date, MT / CT}."

### 12.7 Learner Timeline

One component, two homes: a **Drawer** opened from any learner row in Insights, and a new **Learning Activity** tab on the person page (`apps/web/src/routes/console/User.tsx`, `?tab=insights`; additive tab, no change to existing tabs' content).

- Header: name, team, cohort, Last Active (`MT / CT`), three small facts (Time In Range, Videos Finished, Steps Done).
- Body: the kit `Timeline`, grouped by day with a day header ("Tuesday, December 2" plus the standard MT / CT stamp on each item), newest first. Item types and copy:
  - "Signed In"
  - "Opened Week 1, Step 2" (page view, deduped)
  - "Watched 62 Percent Of {Video}" (from `video_watch`, one item per visit, with minutes)
  - "Finished {Video}"
  - "Checked {Item}" (from `checklist_state`)
  - "Turned In {Step}" (from `submissions`)
  - "Downloaded {File}"
  - "Switched To ChatGPT Path"
  - "Opened Transcript"
  - "Added {Session} To Calendar"
  - "Joined {Session}"
  - "Active 18 Min On Week 1, Step 2" (a collapsed run of `learner_time` buckets within a visit)
- Filters: kind chips **Watching**, **Clicks**, **Steps**, **Time**; Week (Sel). A "Load Older" button pages by 100.
- **Empty:** "No activity yet. Nothing has been recorded for this person." If they predate tracking: "Activity before {date, MT / CT} is not recorded. Progress and turn-ins still show."

### 12.8 Usage (Rollup)

**Question answered:** Who comes back?

Columns: Learner, Team, Sign-Ins, Session Joins, Skill Guide Opens, Lesson Plays, Last Sign-In (`MT / CT`). Above the table, a two-series bar chart of sign-ins and lesson plays by program day. **Filters:** Range, Find, Team. **Sort:** any; default Sign-Ins ascending. Source: `usage_daily` and `skill_opens_daily`, so it works from PR 1 (Lesson Plays reads zero until PR 2 ships, and the column carries the note "Counted from {date, MT / CT}").

**Empty:** "No usage in this range."

## 13. Existing Mockup And Handoff Conventions

### 13.1 What Claude Must Stay Consistent With

The admin portal mockup is a single-page React bundle in **`handoff/admin-mockup/`**. The new screens are added to it, not made as a separate app. Match these exactly.

**Documents (read first):**

- `handoff/admin-mockup/ADMIN-RESTRUCTURE-SPEC.md`: sections 3 (sidebar and tabs) and 4 (the rules: every number opens its list, one roster rule, MT / CT, Title Case, copy is the mockup's).
- `handoff/admin-mockup/ADMIN-SIDEBAR-SPEC.md`, `ADMIN-RESTRUCTURE.md`, `ADMIN-IMPACT.md`
- `handoff/admin-mockup/PHASE7.md` (the People and roster phase, the closest relative of Insights), `PHASE5.md` to `PHASE9.md`, `PLAN.md` (for per-phase doc style)
- `handoff/admin-mockup/CLAUDE-CODE-PROMPT.md` (the existing paste-prompt style)
- `docs/DESIGN.md` (token ramps, semantic tokens, status model; fonts Hanken Grotesk and DM Mono)
- `CLAUDE.md` (repo rules)

**Source files to read and extend:**

- `handoff/admin-mockup/p3-model.jsx`: the shared sample-data model and helpers. New sample data goes here, in the same style.
- `handoff/admin-mockup/p3-cohort.jsx`: **the closest pattern.** `CohortOverview`, `CohortSchedule`, `CohortPeople`, `CohortSubs`, `CohortSettings`, `WeeksDlg`, `QuietTab`, `needsOf`, `todoOf`. The new `CohortInsights` sits in the same `CohortArea` tab list and reuses `QuietTab`'s idea of "who is quiet."
- `handoff/admin-mockup/p3-areas.jsx`, `ia-screens.jsx`, `new-screens.jsx`, `community-screens.jsx`: other screens, for layout, drawer and empty-state patterns.
- `handoff/admin-mockup/AdminMock.jsx` (built bundle) and `AdminRedesign.0ebeb97.jsx` (the R2 reference).
- `handoff/admin-mockup/build_admin.py` and `build.mjs`: how it builds. Output is `dist/index.html`, with the black "Screen" bar and widths 1440, 1280, 1024 and 390. Run `python3 build_admin.py && node build.mjs`.
- `handoff/admin-mockup/compare/README.md`, `compare/r5-phase3/README.md`, and `compare/r5-phase7/shoot.spec.ts` plus `shoot.config.ts` (the Playwright pattern: device scale 2, America/Denver, `?as=admin&parity=r2&now=...`).

**Primitives to reuse** (names as in the mockup and in `apps/web/src/components/r2/kit.tsx`): `Head` (PageHead), `Tabs` (also the segmented control), `Table` (columns with `k`, `l`, `w`, `r`, `hide`, `ns`; `onRow`, `menu`, `empty`), `Card`, `KV`, `Facts`, `St` and `Pill`, `Btn`, `Stat`, `Sel`, `Find`, `Empty`, `Two`, `Bar`, `PBar`, `Timeline`, `Skel`, `ErrorState`, `Stamp`, `I` (icons, only existing ones), and the `.me` (muted note), `.tn` and `.lk` (link) classes. The production equivalents are in `apps/web/src/components/r2/` (`kit.tsx`, `kit.module.css`, `Table.tsx`, `Page.tsx`, `Empty.tsx`, `Status.tsx`, `Card.tsx`, `Menu.tsx`, `Modal.tsx`, `Drawer.tsx`, `Button.tsx`). Do not invent a new component when one of these fits. If something genuinely new is needed (the heatmap cell), build it from tokens and say so in the mockup notes.

**Tokens:** tokens only, from `apps/web/src/styles/tokens.css` (generated; do not edit by hand). Status tones: `ok`, `info`, `bad`, `warn`, `run`, `off`, `neutral`. No raw hex, no raw px for color or radius, no new icon outside the existing set.

**Naming:**

- New mockup file: `handoff/admin-mockup/insights-screens.jsx`, wired into `build_admin.py` like `new-screens.jsx` and `community-screens.jsx`.
- Screenshots: `handoff/admin-mockup/compare/insights/insights-<view>-<1280|390>.png` (for example `insights-videos-1280.png`), plus a `README.md` there in the style of `compare/r5-phase3/README.md`.
- Doc: `handoff/admin-mockup/PHASE10-INSIGHTS.md` (short: what changed, screen list, states covered, deviations).
- The mockup labels itself in the Screen bar as "Cohort, Insights" and each view by its Title Case name.

**Hand-off back:** the new files above, the rebuilt `dist/index.html`, and 1280 and 390 screenshots of every view in its populated state, its empty state and the learner drawer. A list of any deviation from an existing pattern, with the reason.

### 13.2 Screens The Mockup Must Cover

For each of the six views and the learner timeline: populated, empty (before tracking), loading, a filtered state with no results, and the 390 layout. Plus the four summary tiles, the Show Test Accounts switch, and the "Tracking started" note.

### 13.3 Other Handoff Folders (For Context, Not To Edit)

`handoff/lms-v3/` (`CLAUDE.md`, `HANDOFF.md`, `IMPLEMENTATION-SPEC.md`, `PLAN.md`, `PROMPT.md`) and `handoff/step-page-v6/` are the learner-side handoffs. They show how Connor's earlier handoffs were laid out. The learner screens do not change in this build except for invisible instrumentation.

## 14. Build Plan (PR-Sized Steps)

Six PRs, in order. **Each PR stops for Connor's OK** (house rule 9). Each PR adds one `DECISIONS.md` entry (D-277 and up), screenshots at 1280 and 390 for anything visible, and ends with CI green. Do not branch PR N+1 from unmerged PR N without saying so.

Branch names: `insights/pr1-tab-videos-steps-usage`, `insights/pr2-tables-events-downloads`, `insights/pr3-client-events-clicks`, `insights/pr4-video-span-merge`, `insights/pr5-heartbeat-time`, `insights/pr6-timeline`.

### PR 1: Insights Tab, Video Completion, Step Heatmap, Usage Rollup (No Migration)

Uses only data that exists today.

- **Core:** `packages/core/src/cohort-insights.ts` with `videosView`, `stepsView`, `usageView`, `summary` (steps and videos from the staff snapshot's `users`, `progress`, `checks` and `videoProgress`; heatmap states Done, Partial, Not Started, Locked). Tests in `packages/core/test/cohort-insights.test.ts` (roster exclusions, test accounts, empty cohort, removed step).
- **API:** `apps/api/src/console/insights.ts` with `summary` and `usage` routes (usage reads `usage_daily` and `skill_opens_daily`). Videos and steps may come from the snapshot on the client if it already carries the data; otherwise add the `videos` and `steps` routes. Test with the existing console test harness (guard: `users.read` and `viewLearners`).
- **Web:** `apps/web/src/routes/admin/cohort/CohortInsights.tsx`, `insights.vm.ts` (+ `.test.ts`), small view components under `apps/web/src/routes/admin/cohort/insights/` (`VideosView.tsx`, `StepsView.tsx`, `UsageView.tsx`, plus stubs for Time, People and Never Clicked that render their "starts after PR N" empty state). Register the tab in `adminNav.ts`, `router.tsx`, `area.vm.ts`.
- **Tests:** vm unit tests; component tests for empty, loading, error; add `/admin/cohort/:id/insights?view=...` to `compliance/tests/e2e/admin-numbers.spec.ts`; axe on each view.
- **Acceptance:** the tab appears only with `viewLearners`; By Video and By Learner tables sort and filter; each number opens its list; the heatmap shows the right states for the fixture; every time prints MT / CT; the roster rule excludes the test account unless the switch is on; no migration, no change to any existing table or screen; screenshots at 1280 and 390 match the mockup.

### PR 2: Migration 0053, Event Writer, `lesson_play`, Per-User Downloads

Server only. No client change.

- **Migration:** `0053_learner_insights.sql` (Section 5.1), journal and snapshot, Drizzle definitions in `schema.ts`, pins in `schema.test.ts`.
- **Core:** `learner-events.ts` (names, surfaces, `validatePulse`, `bucketOf`, targets registry), `video.ts` span helpers (`unionSpans`, `spansSeconds`, `capSpans`, `watchedPct`).
- **API:** `lib/learner-events.ts` writers; `routes/learner-insights.ts` with `POST /api/learn/pulse` and `POST /api/learn/watch` (Section 9.1; `watch` also writes `lesson_play` and `video_play`); hooks in `files.ts`, `join.ts`, `skill-guides.ts`; `MASQUERADE_QUIET_WRITES` and its test (Section 8); `email-usage.ts` lesson plays; retention in `jobs/prune-logs.ts`.
- **Tests:** API tests with a fixed clock for each route (valid, unknown event name dropped, masquerade 204 and no row, staff no row, rate limit, bucket upsert idempotence, span union idempotence, completion threshold, duration-change reset); download events written for a learner and not for staff or masquerade; `december.test.ts` and goldens unchanged; `schema.test.ts` pins; prune test.
- **Acceptance:** the migration applies cleanly on an empty and on a populated database and is additive only; with the test learner, a download, a join and a skill open each create exactly one event; `lesson_play` counts once per video visit; Usage's Lesson Plays tile shows a number; nothing changes for learners visually; `audit_log` has no new rows from any of this.
- **Production note:** the migration runs on deploy to Railway. Connor approves the PR before merge, and the PR description must say "additive migration, three new empty tables."

### PR 3: Client Events And Never Clicked

- **Web (learner):** `apps/web/src/shell/learner/useLearnerEvents.ts` (queue, flush every 60 s, beacon on hide, the gate from Section 8) and `track(name, fields)`. Wire: `page_view` in the learner shell's route effect; `transcript_open` and `transcript_copy` in `routes/learn/Video.tsx`; `path_switch` in `Step.tsx` and `StepPageRoute.tsx`; `calendar_add` in `calendar-links.ts`, `ics.ts` and `lms-v3/SchedulePage.tsx`; `kit_action` in `lms-v3/Kit.tsx`; `replay_play` where replays play; `tour_open` in `tour/Tour.tsx`. One-line calls only; no layout or copy change.
- **Core and API:** `INSIGHT_TARGETS` registry, `clicksView` in `cohort-insights.ts`, `GET .../clicks`.
- **Web (admin):** Never Clicked view and the Steps heatmap's Opened state.
- **Tests:** unit tests for the queue (dedupe, cap, flush rules) and the gate (masquerade, local, fixture, `mark.disabled` all send nothing); component tests that each instrumented control calls `track` once; admin vm tests; e2e: the test learner clicks the transcript and the row shows in Never Clicked's Clicked By.
- **Acceptance:** every client event in Section 6 fires exactly once per action; nothing fires in masquerade, preview or fixture; no visible change for learners; the Never Clicked view lists the registry with correct counts; bundle growth within budget.

### PR 4: Video Span-Merge Fix

- **Web (learner):** in `Video.tsx`, `StepPageRoute.tsx`, `Step.tsx`, post spans to `/api/learn/watch` per Section 5.4, then call `saveVideoProgress` with `max(local, server)` when it rose. Keep the existing local save and throttle behavior as the fallback if the request fails.
- **Admin:** Videos view reads `max(video_progress.max_pct, video_watch ...)`; add Visits and the history footnote.
- **Tests:** a core test that two visits of 0 to 50 percent and 50 to 100 percent give 100 percent; a component test that a failed request falls back to local; an API test for idempotence (already in PR 2); a test that the checklist auto-check fires when the union first crosses 0.9.
- **Acceptance:** with the test learner, watching the first half in one visit and the second half in another shows about 100 percent and Finished; replaying the same part does not inflate it; the `video_progress` row is still written; no learner-visible change except correct auto-check.

### PR 5: Heartbeat And Time Per Step

- **Web (learner):** `useActivePulse.ts` per Section 7, mounted in the learner shell, using the same flush path as events. Pure rules in core with tests (idle after 90 s, hidden stops, video playing counts, stalled video does not, key change flush, queue cap).
- **Core and API:** `timeView` in `cohort-insights.ts`, `GET .../time`.
- **Web (admin):** Time view and the People view's Time columns (People gets Time In Range and Time Total here); Steps heatmap Partial now includes active time.
- **Tests:** fake-timer tests for the pulse; API bucket tests; vm tests for median, total and never opened; a measurement note for the request budget (requests per minute over a simulated hour).
- **Acceptance:** an idle open tab stops counting after 90 seconds; a hidden tab counts nothing; time on a step appears in the Time view within one flush; a masquerade session adds nothing; request volume within budget (Section 10).

### PR 6: Learner Timeline, People Completion, Polish

- **Core and API:** `timelineView(userId)` merging `learner_events`, `video_watch`, `learner_time` runs, `checklist_state`, `submissions`, `team_seat_cards`, sign-ins; `GET .../user/:userId/timeline` with paging.
- **Web:** the timeline Drawer from every learner row in Insights, and the Learning Activity tab on `routes/console/User.tsx`; People view's Clicked and Videos columns; summary tiles final values; Quiet and Needs Attention chips.
- **Tests:** vm tests (ordering, day grouping in the program day, visit splitting at 30 minutes, empty and pre-tracking states); component tests; e2e on the test learner's timeline; the full `admin-numbers.spec.ts` walk passes for all six views.
- **Acceptance:** the test learner's session appears as a readable timeline in MT / CT; every number across the six views opens its list; screenshots of all views at 1280 and 390 match the mockup; docs updated (`DECISIONS.md`, a short `docs/LEARNER-INSIGHTS.md` describing the tables, events, retention and how to add an event or a target).

## 15. Test And Verification Checklist (Every PR)

- Typecheck, lint, core unit tests, API tests, web tests: green.
- Goldens and `apps/api/test/december.test.ts` unchanged.
- axe: zero serious or critical on each new screen.
- `admin-numbers.spec.ts` includes the new screens and passes.
- Screenshots at 1280 and 390 attached to the PR.
- Live check, after Connor's merge approval, only with `accelerator-test@amplifiedimpact.io`.
- A search of the diff for em dashes, en dashes and the word "Operator" finds nothing.
- PR description lists the house rules and says which were relevant.

## 16. Defaults, Assumptions And Open Questions

Defaults the build should take without asking:

1. Retention 400 days.
2. 90-second idle window, 60-second flush, 5-minute buckets, 30-minute visit gap.
3. "Finished" means 90 percent watched, the same threshold as the checklist auto-check.
4. Insights tab sits between Submissions and Community.
5. No CSV export in v1 (an export would write `audit_log` rows, and house rule 6 keeps that table untouched by this work).
6. Skill-only buyers are not instrumented.
7. Test accounts recorded, hidden by default.

Open for Connor (does not block the build):

1. Add the optional Privacy Policy line in Section 11?
2. Should the learner-facing welcome page or tour mention activity tracking?
3. Is the masquerade allowlist change in Section 8 acceptable, or should it be client-side suppression only?
4. Should an alert ("a learner has gone quiet for 7 days") come later, using this data?

## 17. Appendix: File Index

| Area | Files |
|---|---|
| Schema and migrations | `apps/api/src/db/schema.ts`, `schema.test.ts`, `apps/api/drizzle/0052_session_replay_highlights.sql` (style), `drizzle/meta/_journal.json` |
| Core | `packages/core/src/{mutations,types,video,scope,console-usage,console-masquerade,cohort-roster,time,release}.ts` |
| API | `apps/api/src/lib/usage.ts`, `auth/{sessions,guard,masquerade}.ts`, `routes/{files,join,skill-guides,events}.ts`, `console/{email-usage,guard,records,support-routes}.ts`, `jobs/{prune-logs,scheduler}.ts` |
| Learner web | `apps/web/src/routes/learn/{Video,Step,routes,ics,parts}.tsx`, `step-page/StepPageRoute.tsx`, `lms-v3/{Kit,SchedulePage,V3Frame}.tsx`, `tour/Tour.tsx`, `routes/portal/Vault.tsx`, `components/calendar-links.ts`, `shell/learner/useLearnerPrefs.ts`, `data/{hooks,boot,masquerade}.ts` |
| Admin web | `routes/admin/areas/{CohortArea.tsx,area.vm.ts}`, `routes/admin/cohort/*`, `routes/admin/Learners.tsx`, `routes/console/{Usage,User}.tsx`, `shell/admin/{adminNav,addresses}.ts`, `router.tsx` |
| Tests | `compliance/tests/e2e/admin-numbers.spec.ts`, `apps/api/test/december.test.ts`, `packages/core/test/console-masquerade.test.ts` |
| Legal (read only) | `apps/web/src/legal/{content,agreement}.ts` |
| Mockup | `handoff/admin-mockup/*` (Section 13.1) |

## 18. Prompt For Claude (Mockup)

Paste this into Claude (claude.ai) together with the attached zip.

```
You are designing the admin mockup for a new "Insights" tab in the Cohort area of the Amplified AI Accelerator admin portal. The attached zip has SPEC-learner-insights.md (read Sections 1, 2, 3, 12 and 13 in full) and the existing admin mockup sources, docs and screenshots.

Build on the existing mockup in handoff/admin-mockup/. Add one new file, insights-screens.jsx, wired into build_admin.py the way new-screens.jsx and community-screens.jsx are. Add a CohortInsights screen to the Cohort tab list between Submissions and Community, reusing the primitives already in p3-cohort.jsx and p3-model.jsx (Head, Tabs as the segmented control, Table, Card, Stat, Sel, Find, Pill, PBar, Bar, Two, Empty, Timeline). Do not invent new components when one fits. Tokens only, from the existing tokens. Study CohortPeople, CohortSubs and QuietTab first, and PHASE7.md.

Design six views switched by a segmented control: Videos (By Video and By Learner), Steps (a learner by step heatmap, with a Teams switch), Time (active minutes by day, time per step, by surface), People, Never Clicked, and Usage. Add a four-tile summary strip, a Range filter (Last 7 Days, Last 30 Days, Whole Cohort), a Show Test Accounts switch (off), and a "Tracking started" note. Add a learner timeline Drawer opened from any learner row. Fields, sorts, filters and empty states for each view are in Section 12 of the spec. Use them exactly.

Rules: no em dashes or en dashes anywhere. Title Case headings, tabs, columns, buttons and tile labels. Never the word "Operator" (use "AI Implementer" if a role is needed). Every number is a link or button that opens the list it counts (give each a data-number attribute). Times print as MT / CT. Status never by color alone: use a word or glyph. Use only made-up sample data (Northline Realty, Sample Team, invented learner names, each marked "(made up)"). No real people.

Cover for every view: populated, empty (before tracking), loading, filtered with no results, and the 390 px layout. At 390, the heatmap scrolls horizontally inside a card with a sticky first column and tables hide the columns marked hide.

Deliver: insights-screens.jsx, the changed build_admin.py lines, a rebuilt dist/index.html, screenshots at 1280 and 390 named compare/insights/insights-<view>-<1280|390>.png (populated, empty, drawer), and a short PHASE10-INSIGHTS.md listing what you added and any deviation from an existing pattern with the reason. Stop and show me the result before anything else.
```

## 19. Prompt For Claude Code (Build)

Paste this into Claude Code, in a clean checkout of connor-leiva/amplified-impact-lms on `main`, after Connor has approved the mockup.

```
Build Learner Insights for the Amplified AI Accelerator LMS, following SPEC-learner-insights.md exactly (keep it open; the approved mockup is in handoff/admin-mockup/ with screenshots in compare/insights/). Start with PR 1 only.

What outranks everything else:
1. Every PR stops for Connor's OK. Open the PR, post the link and 1280 and 390 screenshots, and stop. Do not merge. Do not start the next PR until Connor says go.
2. Migrations are additive only. The only migration is 0053_learner_insights.sql in PR 2, three new tables, nothing else changes. audit_log is untouched. Do not touch billing, Stripe, users, roles or tiers. Never edit /agreement.
3. The only test learner is accelerator-test@amplifiedimpact.io. Use it for every live check. Never use a real learner.
4. No em dashes or en dashes anywhere. Title Case headings and labels. Never the word "Operator" (AI Implementer). Times through fmt.mtCt or adminStamp, shown as MT / CT.
5. Nothing is recorded for staff, masquerade, preview or fixture. Reuse the gate in apps/web/src/shell/learner/useLearnerPrefs.ts and follow Section 8 for the server side.
6. Business logic in packages/core with tests. Tokens only. Icons only from ICONS. Every admin number is a link or button with data-number, and the screens are added to compliance/tests/e2e/admin-numbers.spec.ts. axe zero serious or critical. Goldens and december.test.ts unchanged. CI green.
7. First-party only. No third-party analytics. Keep within the performance budget in Section 10.

For each PR: read the matching part of Section 14, make the files it lists, write the tests and acceptance checks it lists, add one DECISIONS.md entry (D-277 and up), list the house rules in the PR description, and attach screenshots at 1280 and 390. PR order: 1 Insights tab, Videos, Steps, Usage (no migration). 2 Migration 0053, writers, lesson_play, per-user downloads. 3 Client events and Never Clicked. 4 Video span-merge fix. 5 Heartbeat and Time. 6 Learner timeline and polish. In PR 2, call out the masquerade quiet-write change and the "additive migration, three new empty tables" note. Report what you changed, what you tested, and anything you were unsure about, then stop for approval.
```
