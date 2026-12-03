# Review files for the branded replay-ready email (D-276)

The replay-ready email, before (`main`) and after (this branch). Each is the template's own output through
`renderEmail('replay-ready', …)`, rendered locally from the same data. Nothing was sent and no database was touched. The
data is fictional apart from the course facts the stored course has: the December 2026 Cohort, a reader named Dana,
Session 1 "Lead-Source ROI Live Build", the Week 1 · Know the Business page, and that week's office hour, "Lead-Source
ROI Office Hours", Thu, Dec 3, 2026, 12:00 PM MT for 60 minutes. The three highlights are made up for the render.

- **How.** Playwright, Chromium, device scale factor 2, full page, at 1280 and 390 wide. The wordmark's hosted URL was
  served from `apps/web/public/brand/`, the same file, and it loaded in both "after" captures.
- **Measured.** At 390 the branch's page is 390px wide (no sideways scroll), and the office hour's time breaks after the
  slash, MT on one line and CT on the next. `main`'s page is 592px wide at 390.
- **What changed.** `main` sends React Email's plain card: a heading made of the subject, one line and a green button.
  The branch sends the learner emails' branded document: the dark band with the wordmark, eyebrow, heading and intro,
  the letter, the session card, Watch Replay, Session Highlights, What to Do Next, the office hours box with View the
  Session, the sign-off and the footer.

| File | What it shows |
|---|---|
| `png/before-replay-ready-1280.png` | `main`: "Replay is up: Session 1 · Lead-Source ROI Live Build", one line, Watch Replay |
| `png/before-replay-ready-390.png` | The same on a phone |
| `png/after-replay-ready-1280.png` | This branch, with three highlights and the week's office hour |
| `png/after-replay-ready-390.png` | The same on a phone |
