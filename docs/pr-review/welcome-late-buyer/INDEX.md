# Review files for the cohort welcome's late-buyer copy (D-275)

The cohort welcome for an owner Week 0's Due is behind, before (`main`) and after (this branch). Each is the template's
own HTML (`cohortWelcomeHtml`), rendered locally from the same data. Nothing was sent and no database was touched. The
data is fictional apart from the course facts the stored course has: the December 2026 Cohort, a reader named Dana,
Week 0 titled Foundations with eight steps, Week 0 due Mon, Nov 30, 2026, 12:00 PM MT, the first live build Wed, Dec 2,
2026, 12:00 PM MT for 90 minutes, the "How the LMS Works" tour flagged, and a set-password link with a placeholder token.
`main` was given seven baseline tasks, the count the live Step 3 has, though on `main` this email never went out: the
job waited on Step 3's table (`no-baseline`).

- **How.** Playwright, Chromium, device scale factor 2, full page, at 1280 and 390 wide. Geist and Geist Mono from
  Google Fonts. The wordmark's hosted URL was served from `apps/web/public/brand/`, the same file.
- **The GIF.** A browser plays it, so each capture served one frame as a still: frame 0 (what Outlook desktop shows),
  taken from `apps/web/public/brand/week0-confetti.gif` itself. The `<img class="ai-gif">` loaded in all four.
- **Measured.** At 390 the page is 390px wide (no sideways scroll) and the GIF fills it; at 1280 the panel is 600px.
- **What changed.** Three lines no longer name a due date that has passed (the preview line, the card's line, the Live
  Build box's line), and the baseline item names no task count. Everything else is the same document.

| File | What it shows |
|---|---|
| `png/before-late-buyer-1280.png` | `main`: "It’s due Mon, Nov 30, 2026…", "Time Your Seven Tasks", "Finish Week 0 by Mon, Nov 30" |
| `png/before-late-buyer-390.png` | The same on a phone |
| `png/after-late-buyer-1280.png` | This branch: "It’s already open, so start now…", "Start Your Time Baseline", "Get as far as you can on Week 0 before then" |
| `png/after-late-buyer-390.png` | The same on a phone |
