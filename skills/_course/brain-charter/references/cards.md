# Question Cards

Every question is multiple choice with AI's guess already filled in, so "yes" is a complete answer. That is what keeps Confirm to ten minutes. The script writes the cards. You show them and save the answers.

## Card Rules

- One fact per question. Up to four questions on a card.
- The first choice is AI's guess, labeled "My guess", with the reason under it in one line.
- Choices come from the team's own evidence: names from the roster, rhythms from the calendar. Plain menus (Weekly, Monthly, Quarterly) appear only when there is no evidence.
- "Nobody yet" or "We don't do this yet" is always a choice where it fits. It is saved as Not Yet, never as a blank.
- A typed answer always works.
- Never a blank box first. Never a question about a Found line. Never more than 24 questions.

## The Order

`brain_file.py cards` gives the next card in this fixed order, most important first:

1. Conflicts
2. The roster
3. Who runs each of the seven parts (two cards)
4. The Owner's Desk page
5. The Money page
6. The Lead Sources page
7. What Needs The Owner (two questions, pick any)
8. The Morning Note
9. The baseline: how long the owner's morning sort takes today. It is asked again in Week 8.
10. Signing pages

It stops at 24. The last five questions are held back so a long list of guesses can never crowd out the rules, the Morning Note or signing. Then one more card, Three Quick Checks, which does not count toward 24: Lines We Never Cross (keep, add or strike), How We Sound (does this sound like you?) and the brand (does this match?).

Marketing, Transactions, Listings and Recruiting detail is not asked in Week 3. Those lines stay Guessed, show in the report under Still Guessed, and open their own week as a two minute card.

## Saving Answers

One call per question, as soon as the answer arrives, so a closed laptop loses nothing. `--by` is the person who answered.

| The Owner Says | The Call |
|---|---|
| Picks "My guess" | `answer brain.json --id <id> --pick guess --by "Name"` |
| Picks another choice, or types an answer | `--pick other --text "the answer"` |
| "Nobody yet" or "We don't do this yet" | `--pick not_yet` |
| "Skip, ask me later" | `--pick skip` |
| Settles a conflict | `--pick a`, `--pick b`, or `--text "the right answer"` |
| The roster is right | `--id roster --pick guess` |
| The roster needs a change | `person brain.json --add "Name" --role "Role"`, `--remove "Name"` or `--name "Name" --role "Role"`, then `--id roster --pick other` |
| Picks owner rules | `--id rules:money --rules closing_7_days,split_or_exception` (add `--text "..." --group leave_out` for a typed rule) |
| Picks a Morning Note | `--id good_work:morning_note --pick c1`, or `--pick starter:short_list` |
| The baseline | `--id baseline --text "30 to 60 minutes"` |
| Signs pages | `--id sign --pages owners_desk,money` |
| Lines We Never Cross | `--id lines_never_cross --pick keep`, with `--strike draft_only` or `--text "a line to add"` |
| How We Sound, the brand | `--id voice --pick guess`, or `--pick other --text "what to change"` |

If the owner picks "None of these, show me starters", show the three starter styles from `assets/starter-notes.json` (Short List, Three Sentences, Numbers First). They are built with placeholders, not made-up facts. The pick is saved and marked Starter.

Before a Morning Note candidate or a voice sample goes in a find file, run `scripts/redact.py scrub` on it so every name but the owner's and every address, phone number, email address and dollar amount is a placeholder. The script refuses to save an example that still holds one.

## Numbered Text, For Any Assistant Without Cards

Send the card's `text` field as it is. The owner answers "1A 2C 3: weekly".

```
Who Runs What

1. Who runs Marketing?
   A. Dana Reyes   My guess. Because Dana runs "Marketing Sync" every Tuesday.
   B. Jordan Avery   You are on every Marketing Sync invite.
   C. Nobody yet
   Or type a name.

Answer like: 1A 2C 3: your words. Question 3 to 6 of at most 24.
```

## Whose Seat

The owner answers, on any seat. On an AI Implementer's seat, answers are saved under that person's name and marked, and the script refuses to sign pages until the owner signs on a run with `--seat owner`.
