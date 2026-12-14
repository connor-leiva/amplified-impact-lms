# The Brain Contract: What Morning Brief Reads From The Brain

Brain Charter writes the brain to AI Office in Google Drive. Morning Brief reads it and never writes to it. Last verified: 2026-12-14, against Brain File version 1.

## Where It Looks

1. AI Office / Brain Charter / `Brain-File-<Team-Name>.json`. Its first two fields are `"kind": "brain-file"` and `"version": 1`. Refuse a file of another kind.
2. If that file is missing: the three Google Docs at the top of AI Office, named How We Work, Good Work and What Needs The Owner. Each line there carries its tag on the next line in square brackets.
3. If neither is there: no brain. Run the version 1.0 way and say "No brain found in AI Office, so nothing here was shaped by How We Work" in What I Used.

## The One Rule

**Use only Found, Confirmed and Corrected lines.** A Guessed, Conflict or Missing line is never used to pick, to word or to route anything. Count the guessed lines once in What I Used, so the owner has a reason to go fix them. A Not Yet line is a fact too: "Nobody yet" means the question goes to the owner.

## The Fields It Reads

| Field | Used For |
|---|---|
| `team.owner`, `team.name`, `team.timezone` | Who "the owner" is, the Doc's heading, what "today" means |
| `people` | Telling a teammate from an outside party, matching a first name to one person |
| `pages[].lines.in_charge` | Sending a question to the person in charge of that part. Never to fill in an owner. |
| `pages[].lines.how_often` and its `rhythm` | Rhythm Check: a rhythm that falls today and is not on today's calendar |
| `owner_rules` | Rule 4, the tie-break, Leave Out Of My Brief, and "You asked to see this" in Decisions Needed |
| `good_work` where `slot` is `morning_note` | The Note's length, opening, lists or sentences, greeting and sign-off. `status: starter` is named as a starter. |
| `voice` (How We Sound) | The Note's tone and words. Never use a word in `words_never_seen`. Used only when its status is confirmed or corrected. |
| `lines_never_cross` | Every line whose status is kept or added is a guardrail for this run. A struck line is not. |
| `ai_employees` | Naming which AI employee an input came from, and noticing when one that should have run left nothing new |
| `files` and `run.last_confirm` | Telling whether a brain Doc was edited by hand after the Brain File was written |
| `baseline` | Nothing. It is the owner's Week 3 estimate, asked again in Week 8. |

## The Owner's Rules

`owner_rules[].group` is one of:

- `always` (Always Bring Me): an open item with no date that matches becomes a candidate under rule 4, and a match breaks ties inside a rule.
- `only_when` (Only When): fires only when a report itself flags the thing, such as a source the Lead Source Review marks below the floor or a miss the misses list counts. The brief never does math to fire a rule.
- `leave_out` (Leave Out Of My Brief): matching items come off the lists, except anything past due that is the owner's own and anything a client or a closing waits on.

Only rules whose status is `confirmed` are used.

## What It Never Does With The Brain

- Never fills in a missing owner or due date from Who's In Charge.
- Never treats a Guessed line as true.
- Never copies a fact out of a Good Work example or a voice sample. They are style, not content.
- Never edits, renames or moves a brain file.
