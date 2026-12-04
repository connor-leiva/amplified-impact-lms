# Phase 10, Cohort › Insights, the mockup alone

`handoff/admin-mockup/dist/index.html` at **device scale 2**, 1280 and 390 wide, America/Denver, shot with
`shoot-mockup.mjs` (beside this file) in Chrome for Testing 158. There is no app build of this tab yet, so there is no left-hand
side: these are the design the build is checked against. A page is its whole frame; a drawer is the frame at the page
top with the drawer open. Every shot is the Screen bar's "NEW: Cohort, Insights" group with "State: default" unless
the name says otherwise. Sample data is made up; this tab's "now" is Tue, Dec 8, 2026, 4:00 PM MT.

| File | What |
|---|---|
| `insights-videos-{1280,390}.png` | Videos, By Video: sorted by Not Started, most first |
| `insights-videos-by-learner-{1280,390}.png` | Videos, By Learner: sorted by Average Watched, lowest first |
| `insights-videos-drawer-{1280,390}.png` | A video's drawer (the first row: Reading the Rubric), one row per learner |
| `insights-steps-{1280,390}.png` | Steps, the learner by step heatmap. At 390 it scrolls sideways in its card, the first column stays |
| `insights-steps-teams-{1280,390}.png` | Steps with the Teams switch |
| `insights-steps-drawer-{1280,390}.png` | A cell (Riley Chen, Week 1, Step 7) opens the learner drawer scrolled to that step, its items marked |
| `insights-time-{1280,390}.png` | Time: Active Minutes By Day, Time Per Step, By Surface |
| `insights-time-drawer-{1280,390}.png` | A step's time, learner by learner (the first row) |
| `insights-people-{1280,390}.png` | People: quietest first. At 390 Time Total and Clicked are hidden |
| `insights-people-drawer-{1280,390}.png` | The learner timeline drawer (Riley Chen), newest first, by program day |
| `insights-people-drawer-empty-{1280,390}.png` | The learner drawer for someone with nothing recorded (Quinn Harlow, never signed in) |
| `insights-never-clicked-{1280,390}.png` | Never Clicked: least used first |
| `insights-never-clicked-drawer-{1280,390}.png` | A thing's Never Clicked number opens its drawer filtered to Never |
| `insights-usage-{1280,390}.png` | Usage: sign-ins and lesson plays by day, then the table, fewest sign-ins first |
| `insights-usage-drawer-{1280,390}.png` | A day's bar (Tue, Dec 8) opens who signed in and played lessons that day |
| `insights-<view>-empty-{1280,390}.png` | "State: empty": tracking not started and nothing recorded; each view's empty words from spec § 12 |
| `insights-<view>-loading-{1280,390}.png` | "State: loading": the kit's skeletons (`Skel`, the Table's own loading rows) |
| `insights-<view>-no-results-{1280,390}.png` | "State: no results": filters that match nothing ("Wren", Week 2, Replay), and Clear Filters |

`<view>` is `videos`, `steps`, `time`, `people`, `never-clicked` or `usage`. 66 files.

To shoot again: build the mockup (`python3 build_admin.py && node build.mjs`, its `fonts/` beside `dist/index.html`),
then from the repo root `node handoff/admin-mockup/compare/insights/shoot-mockup.mjs handoff/admin-mockup/dist/index.html handoff/admin-mockup/compare/insights`.
