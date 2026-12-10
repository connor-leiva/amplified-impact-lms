# Review files for the replay-ready email's cohort line and rotating opening (D-297)

The replay-ready email for two weeks in a row, before (`main`) and after (this branch). Each is the template's own
output through `renderEmail('replay-ready', …)`, rendered locally from the same data. Nothing was sent and no database
was touched. The cohort's name is production's stored form, "Amplified AI Accelerator · December 2026". The rest is
sample data: a reader named Dana, Session 2 "Lead Source Review Live Build" on the Week 2 · Leads That Pay page, and
Session 3 "Monthly Numbers Live Build" on the Week 3 · Numbers on the 5th page, each with three made-up highlights and
a made-up office hour on the Thursday after it, 12:00 PM MT for 60 minutes.

- **How.** Playwright, Chromium, device scale factor 2, full page, at 1280 and 390 wide. The wordmark's hosted URL was
  served from `apps/web/public/brand/`, the same file, and Geist and Geist Mono from the repo's own copies
  (`apps/web/src/home/fonts/`). Both loaded in every capture.
- **Measured.** At 390 the page is 390px wide in both weeks (no sideways scroll).
- **What changed.**
  - The eyebrow. `main` reads "Amplified AI Accelerator · Amplified AI Accelerator · December 2026 Cohort" and its
    footer says "enrolled in the Amplified AI Accelerator · December 2026 Cohort". The branch reads "Amplified AI
    Accelerator · December 2026 Cohort" and "enrolled in the December 2026 Cohort".
  - The opening. `main` reads the same intro and the same first paragraph every week. On the branch Week 2's build
    reads the second pair and Week 3's the third.
  - Nothing else: the card, Watch Replay, Session Highlights, What to Do Next, the office hours box, the sign-off and
    the footer's other lines are the same.

| File | What it shows |
|---|---|
| `png/before-week-2-1280.png` | `main`, Week 2: the program's name twice in the eyebrow, and the one opening |
| `png/after-week-2-1280.png` | This branch, Week 2: the eyebrow once, the second opening |
| `png/after-week-3-1280.png` | This branch, Week 3: the eyebrow once, the third opening |
| `png/after-week-2-390.png` | Week 2 on a phone |
| `png/after-week-3-390.png` | Week 3 on a phone |
