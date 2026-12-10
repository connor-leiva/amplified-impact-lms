---
name: plan-your-2027
description: Runs a planning interview with a real estate team owner or their AI Implementer and turns this year's real numbers into a 2027 plan, built as a designed, interactive one-page HTML scenario planner with a slider for every input. Works backward from the 2027 GCI or closings goal to closings by lead source, lead volume, lead spend, agent count, budget changes and owner take-home, flags every place the plan does not add up, sets 12 monthly targets, names the top 3 risks and who watches each number. Finds 2026 numbers on its own: connected tools, exported reports, or Map Your Spend and Lead Source Review output (HTML reports or team files, in the Project, Google Drive or the chat), with ballpark numbers marked Estimated as the last resort. Use it whenever someone asks to plan next year, set a 2027 goal, work out how many closings or leads a GCI goal takes, build a 2027 budget or business plan, or asks for a monthly check-in against plan, even if they never say "plan your 2027". Not for sorting this year's books (use Map Your Spend) or judging lead sources (use Lead Source Review).
metadata:
  author: Amplified Impact
  version: "1.1"
compatibility: Needs code execution with Python 3.7 or later. Standard library only, no internet. Connected tools such as Sisu, QuickBooks, Google Drive or a CRM are optional.
---

# Plan Your 2027

This skill turns a team's real 2026 numbers into a 2027 plan an owner can read in two minutes: the goal, the closings it takes, where each closing comes from, what the leads cost, what that does to the budget, and where the plan does not add up. It is the third step after Map Your Spend (where GCI goes) and Lead Source Review (which sources close and what they cost), but it never needs them to run.

## Before You Start: This Needs Code Execution

Every number in the plan is counted by the Python scripts in `scripts/`. **If you can't run code, stop and tell the user to turn on code execution.** Do not estimate, add columns up yourself, or write a plan by hand in place of the scripts. If a script fails, fix what it complains about and run it again. Check once: `python scripts/facts.py --help` (use `python3` if `python` is not found).

## Who Does What

- **You ask and listen.** Three big questions, one at a time, each with a default drawn from their own numbers. The sliders on the page handle the rest.
- **The scripts do all the math.** `facts.py` collects the 2026 baseline, `plan.py` works the plan backward from the goal and runs the gap check, the page runs that same math again each time a slider moves, `checkin.py` compares actual with plan. Never do this math yourself and never adjust a result. If a number looks wrong, an input is wrong: fix it and run again.
- **You write a few sentences.** The headline, three findings and the top 3 risks. The script supplies defaults for all of them.

The page layout lives in `assets/plan-template.html`. Never open it, rewrite it or restyle it. `scripts/build_plan.py` fills it in.

Work in a new empty folder, never inside the skill folder. Every script prints its options with `--help` and the full path of each file it writes.

## 1. Intake: Look First, Then Five Doors

**Look before you ask anything.** Map Your Spend and Lead Source Review leave two kinds of output: an HTML report and a team file (JSON). Learners keep them in three places. Check all three, then read everything you found with one command:

1. **The Claude Project's files.** Usually the team files: `Lead-Source-Team-File-<Team>.json` and the Map Your Spend team file.
2. **Google Drive, when a Drive connector is available.** `My Drive / AI Office / Lead Source Review` and `My Drive / AI Office / Map Your Spend`, each holding the HTML report and the team file. Download what is there. Read only: never change, move or delete a Drive file.
3. **This chat.** Earlier artifacts and uploads, and any Drive file or link the user points to.

Match names loosely: spaces or hyphens, any team name, any capitalisation. Names do not have to match at all, because the script recognises each file by what is inside it:

```
python scripts/facts.py use <every file and folder you found> --out facts.json
```

It reads HTML reports and team files in any mix, takes every field they carry, and prints what it found, what it now holds and what is still missing. A team file is a first-class input, not a summary: a plan can be built from team files alone. Only ask for what it lists as missing. `references/intake.md` has the search steps, the commands and where each number sits.

**Then offer the five doors, in this order, in one short message. They can pick or mix** (QuickBooks for spend plus a lead export, for example). Lead with what you already found, so the question is only about the gaps.

1. **Run it on its own.** Pull 2026 numbers through their connected tools (Sisu, QuickBooks, Google Drive, their CRM), the same way Map Your Spend and Lead Source Review pull data. Read only.
2. **Drop in exported reports.** A P&L, a closings list, a lead source export.
3. **Use the Map Your Spend and Lead Source Review output.** HTML reports or team files, found automatically as above.
4. **Run those two skills first.** If they are installed but have not been run, run them, then use their output.
5. **Ballpark numbers by hand.** The last resort: closings, GCI, agent count, top lead sources with rough closings, rough monthly lead spend. Each is labeled Estimated, with one note to rerun the plan once real data exists.

Every number remembers its door and the page prints it. Never block a plan or lecture anyone for missing reports. `facts.py` stops only when it has no closings, no GCI, no agent count or no lead source.

## 2. The Interview: Three Big Questions, Then The Sliders

The page is a scenario planner, so the interview stays short. Ask one question at a time and wait for the answer. Lead each with their own number and a suggested default, so "yes" is a complete answer. `references/interview.md` has the wording and how each answer lands in `answers.json`.

1. The 2027 goal, in GCI or in closings.
2. Each lead source: grow, keep or cut, in one question. Seed it from the lead report (scale what returns well, fix or cut what is below the floor). Ask about a brand new source only if they bring one up.
3. The owner's take-home goal.

Do not ask about anything else. Agent count, deals per agent, average GCI per deal, each source's share, conversion and cost, the company dollar split and every budget line all start from their 2026 numbers and are sliders on the page. If they volunteer a cost to cut, a hiring target or who watches a number, record it. Otherwise leave the defaults.

**When an answer points to a tool, use door 1.** If they answer any question with "find it in Sisu", "check QuickBooks", "it is in my CRM" or the like, do not ask again and do not guess. Pull the number through that connector, read only, and record it with its door:

```
python scripts/facts.py set --agents 102 --door connected --from Sisu --out facts.json
```

If that connector is not available in this chat, say so in one line and offer the next door (an export, or a ballpark marked Estimated).

Say back what you heard in three lines before running the math.

## 3. The Math

```
python scripts/plan.py facts.json answers.json --out Plan-Your-2027-Plan-File.json
```

It works backward: goal to closings, closings to each source at its own 2026 conversion, closings to leads and lead spend, then the effect on the spend map lines and owner take-home. Read what it prints:

- **GAP CHECK** is where the plan does and does not add up: closings without a source, a goal that needs 3x the leads, a source with no track record, agents short of the goal, advertising over the standard, take-home short of the goal.
- **RISKS** is the ranked list you pick the top 3 from, each with a `key`.
- **PLAN STOPPED** means an input is missing or wrong. It says which.

When a check is off, do not quietly fix it and do not reopen the interview. Name it in one line when you hand the page over. Closing that gap is what the sliders are for, and an owner may keep a gap on purpose: the page shows it honestly.

## 4. Write The Sentences And Build

Write `words.json` from GAP CHECK and RISKS (`references/interview.md` shows the shape), then:

```
python scripts/build_plan.py Plan-Your-2027-Plan-File.json --words words.json --out Plan-Your-2027-<Team-Name>.html
```

- **BUILD STOPPED** means a sentence disagrees with the plan. Fix the sentence, not the check.
- **CHECK THESE NUMBERS** means a figure in your sentences is not in the plan data. Fix it and build again.

How to write: talk to the owner as "you". Plain words, short sentences. Every number comes from the plan file. Say "AI Implementer", never "Operator". Say "the standard", never "industry standard". Title Case headings. No em dashes.

**The page is interactive.** It carries the 2026 model and the same math as `plan.py`, so it recalculates in the browser with no rerun:

- A slider and a typed number for every input: the GCI or closings goal, average GCI per deal, each source's share of closings, its lead to closing rate and its cost (per lead, per closing or per month), agent count, deals per agent, the company dollar split, advertising not tied to a source, staffing, other operating cost, the leader's commission and the take-home goal. Each shows its 2026 number and the change.
- Every tile, the source table, the gap check, the 12 monthly targets, the budget lines, the headline, findings and top 3 risks follow the sliders. Your sentences show while the page sits on the plan you built. Once a slider moves, the page writes those lines from the numbers.
- **Reset To Baseline** puts every input back to 2026. **Back To My Plan** returns to the interview plan.
- **Scenarios**: save what is on screen under a name (Conservative, Target, Stretch, or their own), compare them side by side, and **Download Plan File** or **Copy Plan File** for the one they choose. Scenarios are kept in their browser.

## 5. Hand It Over, Tell Them To Play, Offer The Check-In

Give them the HTML file, using the path the script printed. Then, in a few short lines: the goal in closings, the biggest gap, and this: **open the page and move the sliders. Save a Conservative, a Target and a Stretch, pick one, and download its plan file.** Say a person should check the numbers before acting. If any figure is Estimated, say so once.

The downloaded plan file is the plan of record. If they bring one back, `python scripts/plan.py --scenario <that file> --out Plan-Your-2027-Plan-File.json` recomputes it, and `build_plan.py` turns it into a page that opens on that scenario.

Then offer the monthly check-in: a prompt they can schedule for the 6th, after the monthly Map Your Spend and Lead Source Review have run. It reads the plan file they downloaded. `references/check-in.md` has the prompt and how `checkin.py` compares actual with plan.

## Rules That Protect The Owner

- **It reads. It never posts.** Nothing here changes their books, their CRM, their Drive or any connected tool.
- **No invented numbers.** Not in the facts, not in the sentences, not as a placeholder. A missing line is left out and the page says what feeds it.
- **Estimates are named.** A ballpark number goes in with `--door ballpark` and is printed as Estimated.
- **Made-up data gets labeled.** For a demo, run the sample team in `assets/sample/` (`references/intake.md`). It is marked as made-up.
- **Their data stays here.** Do not send a team's files or numbers to any outside service.
- **A plan is not a promise.** No income guarantees. This is a business plan, not tax, legal or accounting advice.

## Running This In Any Assistant

Nothing here depends on one assistant. Upload the zip to Claude as a skill, or add its files to a ChatGPT Project and tell it to read `SKILL.md` first. It needs Python 3.7 or later and nothing else. To check an install: `python tests/run_tests.py` (the test that holds the page to the script also needs Node, and skips itself without it). All tests should pass before a real team's numbers go in.
