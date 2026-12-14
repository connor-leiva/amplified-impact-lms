# Brain Charter

A course skill for Week 3 of the Amplified AI Accelerator. It reads what a team already has, drafts the brain with every line tagged Found, Guessed, Conflict or Missing, has the owner fix the guesses on about two dozen approve-a-guess cards, and saves the brain to AI Office in Google Drive. It is not wired into any week, step or Kit.

| Part | Where |
|---|---|
| The installable zip | `../downloads/brain-charter.zip` |
| What the assistant reads | `SKILL.md`, then `references/` when it says to |
| The counting | `scripts/brain_file.py`, `redact.py`, `render_docs.py`, `build_report.py` |
| The report shell | `assets/report-template.html`, the same tokens and fonts as Map Your Spend and Lead Source Review |
| The made-up sample team | `assets/sample/` (seven find files and the owner's answers), `assets/sample-brain-file.json` |
| The ChatGPT version | `chatgpt/` (Project instructions and setup, every step marked test on a real account) |
| Practice files | `practice/` (seven files with three planted traps) |
| Evals | `evals/evals.json` |
| One kept sample run | `sample-run/` (the report, the Brain File, the three pages, screenshots at 1280 and 390). Not shipped in the zip. |

## What It Writes

To AI Office in Drive: How We Work, Good Work and What Needs The Owner as Google Docs, `Brain-File-<Team-Name>.json` for skills, and `Brain-Charter-<Team-Name>.html` for the owner. The report leads with **Ready For Morning Brief: N of 5**, not a percent.

Five things were added to the design after Connor's research review:

1. **AI Employee Roster:** a second table on Team And Roles, filled from installed skills and scheduled tasks. It gains a row every week and lives in the Brain File as `ai_employees`.
2. **Lines We Never Cross:** a pre-filled block the owner keeps, adds to or strikes (`lines_never_cross`).
3. **How We Sound:** a voice profile drafted from the sent mail already read, with three scrubbed samples (`voice`).
4. **Brand:** colors, fonts and the logo's address from the website, one "does this match?" tap, and the report drawn in the team's main color as the preview (`brand`).
5. **The Context Test:** the last thing the skill says, and a section of the report. Week 8 repeats it.

The second, third and fourth are one extra card, Three Quick Checks, after the 24 question cap.

## Building And Checking

```
python3 skills/_course/brain-charter/tests/run_tests.py
python3 skills/_course/brain-charter/tests/run_tests.py --write-sample skills/_course/brain-charter/sample-run
python3 skills/_course/build.py            # writes downloads/brain-charter.zip
python3 skills/_course/build.py --check    # CI: the committed zip matches its source
```

Never edit the zip by hand. Edit the source and rebuild.
