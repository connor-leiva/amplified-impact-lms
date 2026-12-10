# The Monthly Check-In

After the plan is handed over, offer this once: "Want a monthly check-in that compares actual with plan? It runs after your monthly Map Your Spend and Lead Source Review."

## The Prompt To Schedule

The finished page prints this prompt with the team's name in it and a Copy Prompt button. Schedule it for the 6th of each month, the day after the monthly spend map runs on the 5th.

> Run the Plan Your 2027 monthly check-in for [Team]. Use last month's Map Your Spend and Lead Source Review reports and my plan file (Plan-Your-2027-Plan-File.json). Run checkin.py, then tell me in five lines: closings against the monthly target, GCI against plan, lead spend against budget, the source furthest behind, and the one thing to decide this month. Do not change any numbers in the plan.

Where the assistant can schedule tasks, set it up for them. Where it cannot, they paste the prompt on the 6th with the two reports and the plan file attached.

## Running It

```
python scripts/checkin.py Plan-Your-2027-Plan-File.json --month 2027-01 --spend Map-Your-Spend-<Team>-2027-01.html --leads Lead-Source-Review-<Team>.html
```

- Closings, GCI and lead spend for the month come from the Map Your Spend monthly report. The year to date comes from the same report's months.
- Closings by source come from the Lead Source Review, which covers the trailing 12 months, so they are shown beside the full year plan, not the month.
- With a report missing, pass what they know: `--closings 9 --gci 151000 --lead-spend 13800`.
- Within 5% of plan is on plan. Within 20% is a watch. Past that is behind (or over, for spend).

Write five lines from what it prints. End on the one decision. If nobody is there to answer and no new reports exist, say so and stop. Never fill a month with guesses, and never change the plan file: a new plan is a new run of the skill.
