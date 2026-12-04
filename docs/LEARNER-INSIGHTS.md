# Learner Insights

What the LMS records about how learners use it, where it is kept, who can see it, and how to add to it. The spec is
`handoff/learner-insights/SPEC-learner-insights.md`; the decisions are D-278 to D-283 in `DECISIONS.md`.

## Who Is Recorded

Only learners, in http mode, in a tab that is not a staff preview, with no masquerade. The browser's gate is
`tracksThrough` in `apps/web/src/shell/learner/useLearnerEvents.ts`, which reuses `writesThrough` from
`useLearnerPrefs.ts`. Nothing is recorded for staff, a masquerade, a preview or the fixture build (demo controls and
`?as=` included). The server applies the same rules on `POST /api/learn/pulse`.

All of it is first party. There is no third-party analytics.

## The Tables

Migration `0053_learner_insights.sql` added three tables and changed nothing else.

| Table | One row is | Written by |
|---|---|---|
| `learner_events` | one learner action, at the server's time | the pulse route (browser events) and the server itself (downloads, joins, skill opens, video plays and completes) |
| `learner_time` | active seconds in one 5-minute bucket, per module, step and surface, with the seconds spent watching | the pulse route (the heartbeat's time items) |
| `video_watch` | one learner's merged watched spans of one video, with visits, last watched and completed | `POST /api/learn/watch` |

What was already there and is read as it is: `usage_daily` (sign-ins, joins, lesson plays and guide opens by program day),
`checklist_state` (checks), `submissions` (turn-ins), `video_progress` and `users.last`.

Program days are America/Chicago. Every time on screen goes through `adminStamp` or `fmt.mtCt` (MT / CT).

## The Events

The closed list is `LEARNER_EVENT_NAMES` in `packages/core/src/learner-events.ts`.

- **Sent by the browser** (`CLIENT_EVENT_NAMES`): `page_view`, `transcript_open`, `transcript_copy`, `path_switch`,
  `calendar_add`, `kit_action`, `replay_play`, `tour_open`.
- **Written by the server only:** `video_play`, `video_complete`, `download_vault` (target: the resource id),
  `download_module_file` (target: the file name), `session_join` (target: the session id), `skill_open` (target: the
  skill row id).

The browser queues events (at most 50; a page seen again within 30 seconds is one view) and sends them with the active
time once a minute, when the tab is hidden and when it closes: one `fetch` with `keepalive`, at most 20 events and 8
time items a request. A failed send is dropped. Nothing is ever shown to the learner or waited on.

## Active Time

`useActivePulse` counts a second only while the tab is visible and in focus, with input in the last 90 seconds or a
course video playing in the last 30. Idle stops counting at once and is never back-filled. A second is a watching second
when a video moved in the last 3 seconds. The server floors each item to its 5-minute bucket and caps what one request may
add.

## Where It Shows

- **Cohort › Insights** (`/admin/cohort/:cohortId/insights`): Videos, Steps, Time, People, Never Clicked and Usage, four
  tiles, a Range and Show Test Accounts. Reads `GET /api/console/insights/:cohortId/{summary,usage,clicks,videos,time}`.
- **A learner's timeline** (D-283): the drawer from any learner row or number, and the person page's **Learning
  Activity** tab (`/admin/people/:id?tab=insights`). Reads `GET /api/console/insights/user/:userId/timeline?before=`,
  100 rows a page, newest first. Page views are kept once a day a step; active time is collapsed into one item per place
  per visit (a gap over 30 minutes starts a new visit); a sign-in before the last has only its day.

Who may read: anyone who holds `users.read` and the staff permission `viewLearners`. Every read is read-only and writes
nothing, `audit_log` included (a refusal's row is the guard's).

## Retention

`apps/api/src/jobs/prune-logs.ts` deletes rows older than `USAGE_RETENTION_DAYS` (400 days), as it does `usage_daily`:
`learner_events` by day, `learner_time` by bucket and `video_watch` by last watched. A person's rows have no separate
delete; they age out with retention.

The first `learner_events` row and the first `learner_time` bucket are never pruned. "Tracking started" is the earliest of
the two: the actual go-live, the day tracking first recorded data in production, never a fixed date (Connor, D-279), and
keeping those rows means it never moves forward with retention.

## How To Add An Event

1. Add the name to `LEARNER_EVENT_NAMES`, and to `CLIENT_EVENT_NAMES` if the browser sends it. The database checks only
   lengths, so no migration is needed.
2. Browser events: call `track(name, { target, data })` from `useLearnerEvents.ts` at the control. It is a no-op unless the
   gate is open, so it is safe anywhere. Server events: write the row where the server already handles the action.
3. Give it words in the timeline: a `case` in `timelineItem` (`packages/core/src/cohort-insights-timeline.ts`), and its kind
   in `timelineRows` (a click, unless it is a join or a finish).
4. Add a test in `packages/core/test/learner-events.test.ts` and, for a browser event, the component's test.

## How To Add A Thing Worth Clicking

Never Clicked and People's Clicked read the registry, `INSIGHT_TARGETS` in `learner-events.ts`. Adding a thing is one line:
its label and where it sits (with `{n}` and `{title}` filled from the week), its kind, whether there is one per week, per
kit item, per session or one in all (`each`), and the events that count as clicking it. Then extend the registry test in
`packages/core/test/cohort-insights.test.ts`.
