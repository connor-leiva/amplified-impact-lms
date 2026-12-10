# Intake: Two Paths

The plan needs a 2026 baseline: closings, GCI, agent count, and lead sources with closings. Everything else adds a section. All of it lands in one file, `facts.json`, through `scripts/facts.py`. Each command adds to the same file and prints what it now holds, with where every number came from.

## What To Ask

First look in the chat and the Claude Project for files named `Map-Your-Spend-*.html` and `Lead-Source-Review-*.html`. If they are there, say so and use them. Otherwise ask one question:

> Do you already have your Map Your Spend and Lead Source Review reports? If yes, upload the two HTML files. If not, no problem: give me a few ballpark numbers and we plan from those.

Only these two paths. Do not offer to pause and run the other skills first, and never make a missing report a problem. The ballpark path gets a full plan.

## Path 1: They Have The Reports

```
python scripts/facts.py reports --spend Map-Your-Spend-<Team>.html --leads Lead-Source-Review-<Team>.html --out facts.json
```

Pass one or both. Both reports carry their numbers inside the HTML file, so nothing is retyped. Where each number sits:

| Number | Map Your Spend | Lead Source Review |
|---|---|---|
| GCI, company dollar, advertising, staffing, other operating cost | What If base figures, and the Standard Chart rows | What If totals (GCI, company dollar, advertising) |
| Closings by month | Month By Month | Every Source, by month |
| Leader's own commission | What If, leader | not held |
| Closings, leads, spend and company dollar by source | not held | Every Source and Cost Per Closing |
| Whether a source is paid at closing, its return and verdict | not held | Every Source |
| Agent count | not held | not held: ask |

The agent count is in neither report. Ask for it and record it as a fact they gave you:

```
python scripts/facts.py set --door asked --agents 10 --out facts.json
```

With only one report, take what it holds and ask for the rest as ballpark numbers (path 2). With only the spend map, that is the lead sources and their rough closings. With only the lead review, nothing more is needed to plan: the budget section shows the lines it has.

A PDF or screenshot of a report cannot be read this way. Ask for the HTML file, or use path 2.

## Path 2: Ballpark Numbers

Ask for six things, one message, rough is fine:

1. 2026 closings
2. 2026 GCI
3. Average GCI per deal (skip it and the script divides)
4. Agent count
5. Top lead sources, with rough closings each
6. Rough lead spend a month

```
python scripts/facts.py set --door ballpark --closings 60 --gci 900000 --agents 5 --monthly-lead-spend 4000 --out facts.json
python scripts/facts.py source --door ballpark --name "Sphere" --closings 35 --out facts.json
python scripts/facts.py source --door ballpark --name "Zillow" --closings 15 --paid-at-close --out facts.json
```

If they know leads or spend for a source, add `--leads` and `--spend`. Every figure entered this way prints as Estimated, and the page carries one note to rerun the plan once the reports exist. Do not add more warnings than that.

## Checking The File

`python scripts/facts.py show facts.json` prints every number and where it came from. A later command replaces an earlier number for the same field, so a report read after a ballpark number takes its place.

## The Team Name And The Sample

```
python scripts/facts.py team --name "Their Team Name" --out facts.json
```

For a demo, use the made-up Northline Realty Team in `assets/sample/`: its two reports go through path 1, the agent count is 10, and `sample-answers.json` and `sample-words.json` are a finished interview. The reports are marked as samples, so the plan is too.
