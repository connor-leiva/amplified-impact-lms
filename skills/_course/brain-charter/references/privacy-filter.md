# The Email Privacy Filter

Email is the most sensitive source, so it gets three gates and a short list of what may be kept. Read this before the Mail Pass, every time. The Mail Pass runs only after the owner of the mailbox said yes on the permission card.

## The Three Gates

| Gate | When | What It Does |
|---|---|---|
| Who | Before any search | Search sent mail only, the last 90 days, and only messages to people on the roster. Client mail and personal mail never enter the search. The inbox is read only if the owner chose it. |
| Subject | Before opening | Read the subject, date and names only. Skip any thread whose subject points to pay, splits, hiring or firing, discipline, health, family, legal, taxes, banking, loans or wires. |
| Body | After opening | If the message turns out to be private, drop it and keep nothing. Count it as skipped. |

Build the search from the roster: sent mail, newer than 90 days, to the teammates' addresses the connector shows. Open at most 40 messages.

## Skip Words For The Subject Gate

pay, payroll, salary, bonus, raise, split, commission dispute, cap, offer letter, hire, hiring, fire, firing, termination, resign, write-up, warning, discipline, PIP, review (of a person), HR, medical, doctor, health, leave, FMLA, family, divorce, custody, legal, lawsuit, attorney, subpoena, tax, 1099, W-2, bank, banking, loan, mortgage (the owner's own), wire, routing, account number, password, login, personal, private, confidential.

When in doubt, skip it and count it.

## What May Be Kept

Patterns only:

- how often the owner writes the team
- who the owner hands what to, by topic
- up to ten notes on how the owner sounds: tone, openers, sign-offs, words they use, words never seen
- up to three Good Work candidates for the Morning Note, shown only to the owner
- three short voice samples for How We Sound

## What Is Never Kept

Anyone else's words, client names or details, money figures, attachments, personal mail, or anything from a skipped thread.

## Saving An Example

When an example or a sample is saved, every name but the owner's and every address, phone number, email address and dollar amount is swapped for a placeholder:

```
python scripts/redact.py scrub example.txt --names brain.json --keep "Owner Name" --out example.clean.txt
```

Read the result once: a first name the roster did not hold can slip through. `brain_file.py` and `redact.py check` refuse the save if an email address, a phone number, a dollar amount or an account number is left.

## What The Report Says

Plain numbers: how many emails were opened (`items`), how many were skipped as private (`skipped_private`), and that only patterns and the picked examples were kept. Put both counts in the sent mail find file's `source` block.

## Secrets Anywhere

A password, code, login or account number found in any source is flagged by kind under `flags` ("A login", "An account number") with where it was, and never repeated, not even in part.
