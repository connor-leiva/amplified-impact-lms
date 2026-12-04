# Phase 10: Cohort › Insights, the mockup

The mockup for SPEC-learner-insights.md § 12, drawn on the existing admin mockup and checked against § 13. Nothing here
is built in the app. Screenshots are in `compare/insights/` (its README lists all 66).

## What Changed

| File | Change |
|---|---|
| `insights-screens.jsx` | New. The tab, its sample data, the six views, the drawers. 608 lines |
| `build_admin.py` | 1 line reads the new file after `p3-areas.jsx`; 7 `rep()` edits wire it in; one CSS block. See `build_admin.py.diff` |
| `AdminMock.jsx`, `dist/index.html` | Rebuilt (`python3 build_admin.py && node build.mjs`). Before the change the rebuild was byte for byte the shipped files |

The seven `rep()` edits: Insights in `AREAS.cohort` between Submissions and Community; `insights` in `ALIAS`;
`CohortArea` renders `<CohortInsights />`; "Cohort › Insights" in the Screen list's four-pages group; a new first group,
"NEW: Cohort, Insights" (Videos, Videos By Learner, Steps, Steps Teams, Time, People, Never Clicked, Usage, Learner
Timeline); its entries in `NEW`; and "State: no results" in the Data state select.

## Screens

The tab: a "Tracking started" note, Range (Last 7 Days, Last 30 Days, Whole Cohort) and Show Test Accounts (off) on the
right; four tiles (Active This Week, Video Watched, Time Per Learner, Quiet Learners), each a button to the list it
counts; the six views on `Tabs` (a select at 390, as every tab strip is); a drawer from any learner row.

| View | Opens from its numbers |
|---|---|
| Videos, By Video and By Learner | Started, Finished, Not Started and Median Watched open the video's drawer, filtered; a learner's figures open their timeline at Watching |
| Steps (heatmap, Learners or Teams) | A cell opens that learner's timeline scrolled to the step; % Done opens People filtered to who has not finished it; a team's "5 Learners" opens People for the team |
| Time | A day's bar opens who was active that day; Learners and Never Opened open People filtered; the times open the step's or surface's learners |
| People | Time, Videos, Steps Done and Clicked open the learner's timeline at Time, Watching, Steps or Clicks |
| Never Clicked | Clicked By and Never Clicked open the thing's drawer filtered to Clicked or Never |
| Usage | A day's bars open that day's learners; each count opens the learner's timeline |

Every figure carries `data-number`. A scripted walk of all six views, both switches and four drawers finds no figure
outside one, except the words inside timeline items ("Watched 62 Percent Of ...", "9 min"), which describe an event
and count nothing.

## States Covered

For each view at 1280 and 390: populated, empty (Screen bar "State: empty"), loading ("State: loading"), filtered
with no results ("State: no results", which sets Find to "Wren", Week 2, Replay), and error ("State: error", the kit's
`ErrBox` with Retry; not shot). The learner drawer: populated, scrolled to a step, and empty. Every empty uses § 12's
words:

- Videos: "No one has pressed play yet." In code and not reachable with the sample: "No videos are open yet. They show
  here when week 1 opens."
- Steps: "No learners in this cohort yet." In code: "No steps are open yet."
- Time: "Time starts showing once learners use the LMS after Dec 1, 9:00 AM MT / 10:00 AM CT." In code: "No active
  time in this range."
- People: "No learners in this cohort yet."
- Never Clicked: "Clicks show here once learners use the course after Dec 1, 9:00 AM MT / 10:00 AM CT."
- Usage: "No usage in this range."
- Learner drawer: "No activity yet. Nothing has been recorded for this person." and, under a timeline, "Activity
  before Dec 1, 9:00 AM MT / 10:00 AM CT is not recorded. Progress and turn-ins still show."
- Filters with no match, every view and drawer: "Nothing matches these filters." and Clear Filters.

## Deviations From An Existing Pattern, And Why

1. **Drawer, Stamp and Timeline are new to the mockup.** The mockup draws no detail drawer, no MT / CT stamp and no
   kit Timeline; the app has all three (`components/r2/Drawer.tsx`, `kit.tsx`). They are drawn here with the app's
   props and look, from the mockup's own modal parts (`.scrim`, `.modal`, `.mh`, `.mf`) and `.tl`.
2. **The heatmap cell is new** (§ 13.1 allows it): `.hc` with a glyph per state (check, half dot, dot, dash, lock) and
   the word in its accessible name. Tokens only: `--okb`/`--ok`, `--infob`/`--info`, `--sub`, `--line2`, `--hov`.
3. **The day bars are new.** The mockup's only daily chart (Revenue › Usage, "Sign-ins per day") is a picture. Here
   each day is a button with `data-number`, a hover tip, and value labels on the one-series chart. § 12.4 names `Bar`,
   but the kit's `Bar` is a progress bar; `PBar` is used where a percent sits in a table.
4. **Columns marked hide drop at 390 here, but the kit's Table does not do that.** Both the mockup's `Table` and the
   app's `Table.tsx` draw every column on a phone. § 12.1 assumes they hide. `insights-screens.jsx` drops them before
   the Table sees them (`insCols`). Recommend: a `hidePhone` flag on `Column` in `Table.tsx`.
5. **Default sorts are applied to the rows**, not shown on the header: neither Table has a default sort. The header
   arrow appears after a click. Recommend: a `defaultSort` prop, or sort in the view-model.
6. **Show Test Accounts is the mockup's checkbox row** (`.ckr`) with `role="switch"`. Neither the mockup nor the kit
   has a switch.
7. **Two-way switches** (By Video / By Learner, Learners / Teams, a drawer's status) are `p3-model.jsx`'s `Seg`, which
   stays segmented at 390. The six views are `Tabs`, as `CohortSubs` does it.
8. **Select wording.** § 12 writes "All" for each filter's first option; the selects read "All Paths", "All Statuses",
   "All Weeks", "All Kinds", "All Teams", "All Surfaces", "All States", so each says what it filters, as the mockup's
   other selects do. Sort Rows reads "Sort By Last Active", "Sort By Name", "Sort By Progress".
9. **"Nothing matches these filters."** is used on every view (§ 12 gives it for Videos only).
10. **Video drawer:** Team sits under the learner's name, not in its own column, to keep seven fields in the drawer.
11. **Timeline items the spec's list does not name**, so the Clicks chip covers every tracked thing: "Played {Session}
    Replay", "Opened Skill Guides", "Opened LMS Tour". A Kit item reads "Downloaded {Item}". Drop the three if the list
    should be exact.
12. **"Tracking started: {stamp}"** has a colon, so "Not started yet" reads.
13. **Sample data lives in `insights-screens.jsx`**, not `p3-model.jsx` (§ 13.1), so the change is one file. It moves
    in one cut.
14. **The tab has its own roster**: Northline Realty and Sample Team, nine invented learners and the test account,
    because the brief allows only those two teams. Cohort › People and Overview still show the earlier rounds' seven
    teams. Team names are unmarked, as everywhere else in the mockup; every learner name says "(made up)".

## Assumptions For Connor

- **Range** changes Time, People's Time In Range, Usage, the Time Per Learner tile and the drawer's Time In Range.
  Videos, Steps and Never Clicked count everything since the cohort began.
- **A team's heatmap cell** is Done when every member is done, Partial when any member has done or started it,
  Opened when any only viewed it. It opens People for that team, not finished.
- **"n of N" on a video** counts the learners who can see it: a Claude Path video is out of the Claude learners.
- **% Done** counts the rows on screen, after Find.
- **Time Per Step** lists every open step, the ones with no time too, so Never Opened shows. A Surface other than Step
  empties it: time on the Kit or the Vault is not tied to a step.
- **The time chart starts when tracking did.** For Last 30 Days and Whole Cohort it says "Days before Dec 1 were not
  tracked."
- **"Tracking started"** is the first recorded row (Dec 1, 9:42 AM MT); the footnotes' date is the ship time (Dec 1,
  9:00 AM MT).
- **Opened is drawn** in the heatmap, as it is after PR 3. Before PR 3 it is hidden (§ 12.3).
- **The tab's "now" is Tue, Dec 8** (Week 2 open, Week 3 locked). The Cohort head's status comes from the Screen bar's
  Cohort select; set it to "Week 2" to match.

## Not Drawn

- The person page's Learning Activity tab (§ 12.7's second home). `InsLearner` is the component it would use.
- Error states were not shot; "State: error" shows them.

## New Words

Spec words are used as written. These are new and need Connor's OK before they are copy:

- Tile lines: "Any time or event in the last 7 days", "Average of each learner's videos", "Median active time,
  {Range}", "No activity in 7 days".
- Chart and card titles: "Active Minutes By Day", "Time Per Step", "By Surface", "Sign-Ins And Lesson Plays By Day";
  "Program days, Central time".
- Notes: under Steps ("Done: the step is verified or every check is done. Partial: ..."), People ("Quiet: no activity
  in 7 days. Needs Attention: ..."), Never Clicked ("Only things in open weeks are listed."), Usage ("Sign-ins, joins
  and skill guide opens are counted for the whole cohort.").
- Labels: "Both Paths", "{n} Learners", "Path Toggle", "Week {n} Files", "Of Which Watching",
  "Active Time", the heatmap's "Highlight".
- Drawer: "{Step}: {State}. Its items are marked below." / "Nothing is recorded on this step yet.", "No one yet.",
  "Test account, hidden unless Show Test Accounts is on".

## Checks Run

- No em dash or en dash in `insights-screens.jsx`, the CSS block or `build_admin.py.diff`, and the role is only ever "AI Implementer".
- No colour in the new CSS that is not one of the mockup's tokens.
- Every page and drawer renders with no console or page error at 1280 and 390.
- Clicked through: the Cohort tab strip, both switches, Range, Show Test Accounts (9 learners becomes 10), each tile,
  % Done, a heatmap cell, a video drawer into a learner and back, Escape, "State: no results" and Clear Filters.
