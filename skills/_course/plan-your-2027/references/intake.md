# Intake: Look First, Then Five Doors

The plan needs a 2026 baseline: closings, GCI, agent count, and lead sources with closings. Everything else adds a section. All of it lands in one file, `facts.json`, through `scripts/facts.py`. Each command adds to the same file and prints what it now holds, with the door every number came through.

## Look First

Map Your Spend and Lead Source Review each leave an HTML report and a team file (JSON). Find them before asking the user anything.

| Where | What Is Usually There | How To Look |
|---|---|---|
| The Claude Project | Team files: `Lead-Source-Team-File-<Team>.json`, the Map Your Spend team file (`team-file.json` or `Map-Your-Spend-Team-File-<Team>.json`). Sometimes the HTML reports | List the Project's files and open anything that looks like either skill's output |
| Google Drive (when a Drive connector is available) | `My Drive / AI Office / Lead Source Review / Lead-Source-Review-<Team>.html` and `Lead-Source-Team-File-<Team>.json`. `My Drive / AI Office / Map Your Spend /` holds the same pair for that skill | Search Drive for the `AI Office` folder, open each skill's subfolder, and download the HTML and JSON files. Also search by name: "Lead Source Review", "Lead Source Team File", "Map Your Spend" |
| This chat | Earlier artifacts and uploads | Scroll back. Use any file or Drive link the user points to |

Match names loosely. Spaces or hyphens, any team name, any capitalisation, `.html` or `.json`: all count. When unsure whether a file is one of these, hand it to the script anyway. It recognises each file by what is inside it and ignores the rest.

Drive is read only here. Download or read the files. Never rename, move, edit or delete anything in Drive.

Save what you found into your work folder and read all of it with one command:

```
python scripts/facts.py use <files and folders ...> --out facts.json
```

It prints `FOUND` with each file and what it is, then everything `facts.json` now holds, then exactly what is still missing. Ask only for that.

Where both a report and a team file exist for the same skill, the HTML report wins where they overlap, because it carries more detail, and the team file fills in what the report lacks (the agent count, for one).

## What Each File Carries

| Number | Map Your Spend HTML report | Map Your Spend team file | Lead Source Review HTML report | Lead Source Review team file |
|---|---|---|---|---|
| Closings and GCI | yes | yes, by month | yes | yes, latest review |
| Closings by month | yes | yes | yes | only if the file has them |
| Company dollar, advertising | yes | yes, from the accounts | yes | yes, from the percentages it stores |
| Staffing, other operating cost | yes | yes, from the accounts | no | no |
| Leader's own commission | yes | yes | no | no |
| Agent count | no | yes | no | yes |
| Closings by source | no | no | yes, every source | Sphere exactly, the top company from its share, the rest as one line |
| Leads, spend, company dollar by source | no | no | yes | only if the file has them |
| Return and verdict by source | no | no | yes | yes |

**Planning from a Lead Source Review team file alone.** The file stores sphere closings exactly, the top company as a rounded share, and a return and verdict for each judged source, but not a closings count for every source. The script plans Sphere, the top company, and one line called All Other Sources for the remainder, and says so on the page. It also lists the sources the review named without a count. Ask for rough 2026 closings for those only:

```
python scripts/facts.py source --door ballpark --name "Open Houses" --closings 15 --out facts.json
```

Each one added comes out of All Other Sources, keeps the return and verdict from the team file, and prints as Estimated. Lead counts and spend by source are not in a team file: ask for them only for sources the owner wants to grow, or leave them out and the page says the work behind that source is not sized.

A PDF or screenshot of a report cannot be read this way. Ask for the HTML file or the team file, or use another door.

## The Five Doors

After looking, send one short message. Lead with what you found, then offer the doors for whatever is missing:

> I found your Lead Source Review team file and your Map Your Spend report, so I have closings, GCI, your budget lines and 102 agents. For the rest, pick whatever is easiest, and you can mix them:
> 1. I pull it from your connected tools (Sisu, QuickBooks, Google Drive, your CRM).
> 2. You drop in exports: a P&L, your closings, a lead source report.
> 3. I use more of your Map Your Spend and Lead Source Review output, if there is some I missed.
> 4. We run those two skills first, then use what they produce.
> 5. You give me ballpark numbers and we plan from those.

If nothing is missing, skip the question and go to the interview.

### Door 1: Connected Tools

Use the connectors the same way Map Your Spend and Lead Source Review do: read only, 2026 only. Record each figure with the tool's name:

```
python scripts/facts.py set --door connected --from QuickBooks --gci 2400000 --advertising 192000 --people 312000 --other 144000 --company-dollar 1092000 --out facts.json
python scripts/facts.py set --door connected --from Sisu --closings 150 --agents 10 --monthly "10,12,16,18,19,20,19,18,18,16,12,10" --out facts.json
python scripts/facts.py source --door connected --from "Follow Up Boss" --name "Open Houses" --closings 15 --leads 600 --spend 24000 --out facts.json
```

Record a figure only as the tool reported it. If you would have to add rows up to get it, export the rows and use door 2, so a script does the adding. Never write to a connected tool.

### Door 2: Exported Reports

A closings list with one row per closing is counted by the script:

```
python scripts/facts.py tally closings.csv --date "Close Date" --gci GCI --source "Lead Source" --agent Agent --year 2026 --from "closings.csv" --out facts.json
```

It counts closings, GCI, closings by source, closings by month and the agents who closed. It stops if a column name is wrong. For a P&L, record the totals the P&L itself prints with `facts.py set --door export --from "P&L 2026"`. For lead counts and spend by source, use `facts.py source --door export`.

### Door 3: Map Your Spend And Lead Source Review Output

`facts.py use`, as above. Run it again whenever the user points to another file.

### Door 4: Run The Skills First

If Map Your Spend or Lead Source Review is installed and has not been run, offer to run it now. Follow that skill's own instructions end to end, then come back and run `facts.py use` on what it wrote. If they would rather not, move to another door without comment.

### Door 5: Ballpark Numbers

The last resort, and a real one. Ask only for what is still missing, rough is fine:

```
python scripts/facts.py set --door ballpark --closings 60 --gci 900000 --agents 5 --monthly-lead-spend 4000 --out facts.json
python scripts/facts.py source --door ballpark --name "Sphere" --closings 35 --out facts.json
python scripts/facts.py source --door ballpark --name "Zillow" --closings 15 --paid-at-close --out facts.json
```

Every figure entered this way prints as Estimated, and the page carries one note to rerun the plan once real data exists. Do not add more warnings than that.

A plain fact the owner simply knows, such as the agent count, is not an estimate: `facts.py set --door asked --agents 10`.

## Mixing Doors

Run the commands in any order against the same `facts.json`. A later command replaces an earlier number for the same field, so pull the better source last. `python scripts/facts.py show facts.json` prints the file with each number's door.

## The Team Name And The Sample

```
python scripts/facts.py team --name "Their Team Name" --out facts.json
```

For a demo, use the made-up Northline Realty Team in `assets/sample/`: run `facts.py use` on that folder, set the agent count to 10, and `sample-answers.json` and `sample-words.json` are a finished interview. The files are marked as samples, so the plan is too.
