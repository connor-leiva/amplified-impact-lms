# The Interview

Three big questions, one at a time. Each shows their number and offers a default. Write the answers into `answers.json` as you go. Everything else is a slider on the page, starting from their 2026 number.

## The Three Questions

1. **The goal.** "You closed 150 deals for $2,400,000 in GCI in 2026. What is the 2027 goal? Give me a GCI number or a closings number." Default to offer: their 2026 GCI plus a growth figure they name. Never suggest a goal as a prediction.
2. **Sources, in one question.** List every source with its 2026 closings and a suggested call, and ask them to confirm or change it: "Sphere 70, grow. Zillow 50, keep. Facebook 15, cut. Open Houses 15, grow. Right?" Seed each call from the Lead Source Review: a source judged Good or better defaults to grow, one in line defaults to keep, one below the floor defaults to cut. With no review, default to keep. If they name a closings number for a source, record it. A new source needs a closings target, and may carry planned leads and spend. Add one only if they bring it up.
3. **Take-home.** "What do you want to take home in 2027?" Skip it if they would rather not say. It is a slider too.

## What You Do Not Ask

Agent count, deals per agent, average GCI per deal, each source's share, conversion and cost, the company dollar split, staffing, other operating cost and advertising not tied to a source all start at their 2026 numbers. The owner moves them on the page. Record one only when they volunteer it:

- A cost to cut goes under `costs`, with the dollars.
- A hiring target and a one sentence recruiting plan go under `agents`.
- A name for who watches a number goes under `watchers`. A blank is fine: they can type a name into the page.

## When The Answer Is A Tool

"Find it in Sisu." "It is in QuickBooks." "Check my CRM." That is door 1, not a non-answer. Pull the number through that connector, read only, and record where it came from:

```
python scripts/facts.py set --agents 102 --door connected --from Sisu --out facts.json
```

Never ask the same question again and never fill in a guess. If the connector is not available in this chat, say so in one line and offer an export or a ballpark, which is marked Estimated.

## answers.json

```json
{
  "goal": {"type": "gci", "value": 3000000},
  "sources": [
    {"name": "Sphere", "decision": "grow"},
    {"name": "Zillow Flex / Preferred", "decision": "keep"},
    {"name": "Facebook And Instagram Ads", "decision": "cut"}
  ],
  "new_sources": [{"name": "Google Local Services Ads", "closings": 8, "leads": 320, "spend": 28800}],
  "costs": [{"line": "people", "decision": "cut", "change": -52000, "note": "One open seat is not refilled."}],
  "agents": {"target": 12, "plan": "Two hires by April."},
  "owner_take_home": 900000,
  "watchers": [{"number": "closings", "who": "Jordan Avery"}]
}
```

- `goal.type` is `gci` or `closings`.
- Source names must match the facts exactly. Decisions: `grow`, `keep`, `cut`. A source left out is kept. `closings` on a source sets its 2027 target outright.
- Closings the goal needs beyond the kept sources are shared across the sources marked grow, in proportion to their 2026 closings. With nothing marked grow, the gap check shows the closings with no source.
- Cost lines: `advertising`, `people`, `other`. `change` is dollars a year, negative for a cut.
- Watcher numbers: `closings`, `sources`, `spend`, `misses`, `recruiting`, `takehome`.
- `avg_gci_per_deal` at the top level overrides the 2026 average, only when the owner gives one.

## words.json

```json
{
  "headline": ["$3,000,000 takes 188 closings.", "Zillow is still over a quarter."],
  "findings": [
    {"status": "on", "text": "Every one of the 188 closings has a source."},
    {"status": "off", "text": "Zillow stays at 50 closings, 26.6% of the plan against a 25% line."},
    {"status": "hold", "text": "Advertising is 5.9% of GCI against a 5% standard."}
  ],
  "risks": [
    {"key": "concentration", "title": "Zillow is still more than a quarter of the plan.", "text": "Grow around it. Do not cut it."}
  ]
}
```

- **Headline:** two short sentences. The goal in closings, then the biggest gap. It cannot say the plan adds up while a gap check is off.
- **Findings:** three. `status` is `on`, `off`, `hold` (shows as Watch) or `quiet`, matching the gap check.
- **Risks:** three, each with a `key` from the RISKS list `plan.py` printed. The tag and size beside each risk come from the plan, not from your sentence.
- Every number must be in the plan file. Do not round differently or combine figures into a new one.

## How The Math Works

1. **Goal to closings.** GCI goal divided by average GCI per deal, rounded up.
2. **Closings to sources.** Cut is zero, keep is the 2026 count, grow shares what is left.
3. **Sources to leads.** 2027 closings divided by that source's own 2026 conversion. A source with no lead count is flagged, not guessed.
4. **Leads to spend.** Leads times that source's 2026 cost per lead. A fee paid at closing scales with closings and sits in cost of sale, not advertising.
5. **Spend to the budget.** Company dollar follows each source's own 2026 company dollar per closing. Staffing and other operating cost move only by what the owner said. Net operating income is what is left. Take-home adds the leader's own commission, held at 2026.
6. **Months.** The year's closings spread across 12 months in the shape of their 2026 closings, or evenly when months are not on file.

The page runs these same steps each time a slider moves. A source's share of closings times the goal gives its closings; when the shares add to 100% every closing lands on a source, and when they do not the gap check says how many are missing or extra. Agent capacity compares the closings each agent needs with the deals per agent on the slider.

Flags: 2x the leads is a watch and 3x is off, a source with no 2026 closings has no track record, growing a source the review judged off is off, and one company above a quarter of closings is off.
