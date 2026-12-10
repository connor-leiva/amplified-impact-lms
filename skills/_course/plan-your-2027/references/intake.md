# Intake: Five Doors

The plan needs a 2026 baseline: closings, GCI, agent count, and lead sources with closings. Everything else adds a section. All of it lands in one file, `facts.json`, through `scripts/facts.py`. Each command adds to the same file and prints what it now holds, with the door every number came through.

## What To Say

Send one short message:

> Let's get your 2026 numbers in. Pick whatever is easiest, and you can mix them:
> 1. I pull them from your connected tools (Sisu, QuickBooks, your CRM).
> 2. You drop in exports: a P&L, your closings, a lead source report.
> 3. I use your Map Your Spend and Lead Source Review reports.
> 4. We run those two skills first, then use what they produce.
> 5. You give me six ballpark numbers and we plan from those.

Before asking, look in the chat and the Claude Project for files named `Map-Your-Spend-*.html` and `Lead-Source-Review-*.html`. If they are there, say so and offer door 3 first.

Never make a missing report a problem. Door 5 gets a full plan.

## Door 1: Connected Tools

Use the connectors the same way Map Your Spend and Lead Source Review do: read only, 2026 only. Pull totals, then record each with the tool's name:

```
python scripts/facts.py set --door connected --from QuickBooks --gci 2400000 --advertising 192000 --people 312000 --other 144000 --company-dollar 1092000 --out facts.json
python scripts/facts.py set --door connected --from Sisu --closings 150 --agents 10 --monthly "10,12,16,18,19,20,19,18,18,16,12,10" --out facts.json
python scripts/facts.py source --door connected --from "Follow Up Boss" --name "Open Houses" --closings 15 --leads 600 --spend 24000 --out facts.json
```

Record a figure only as the tool reported it. If you would have to add rows up to get it, export the rows and use door 2, so a script does the adding. Never write to a connected tool.

## Door 2: Exported Reports

A closings list with one row per closing is counted by the script:

```
python scripts/facts.py tally closings.csv --date "Close Date" --gci GCI --source "Lead Source" --agent Agent --year 2026 --from "closings.csv" --out facts.json
```

It counts closings, GCI, closings by source, closings by month and the agents who closed. It stops if a column name is wrong. For a P&L, record the totals the P&L itself prints with `facts.py set --door export --from "P&L 2026"`. For lead counts and spend by source from a lead export, use `facts.py source --door export`.

If the export is messy (card statements, a raw ledger), door 4 is the better path: Map Your Spend sorts it properly.

## Door 3: The Two Reports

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
| Agent count | not held | not held: ask, or pull it from Sisu |

The agent count is in neither report. Ask for it and record it: `facts.py set --door connected --from Sisu --agents 10` or `--door ballpark`.

A PDF or screenshot of a report cannot be read this way. Ask for the HTML file.

## Door 4: Run The Skills First

If Map Your Spend or Lead Source Review is installed and has not been run, offer to run it now. Follow that skill's own instructions end to end, then come back here and use door 3 on what it wrote. If they would rather not, move to another door without comment.

## Door 5: Ballpark Numbers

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

Every figure entered this way prints as Estimated, and the page carries one note to rerun the plan once the reports exist. Do not add more warnings than that.

## Mixing Doors

Run the commands in any order against the same `facts.json`. A later command replaces an earlier number for the same field, so pull the better source last. `python scripts/facts.py show facts.json` prints the file with each number's door.

## The Team Name And The Sample

```
python scripts/facts.py team --name "Their Team Name" --out facts.json
```

For a demo, use the made-up Northline Realty Team in `assets/sample/`: its two reports go through door 3, the agent count is 10, and `sample-answers.json` and `sample-words.json` are a finished interview. The reports are marked as samples, so the plan is too.
