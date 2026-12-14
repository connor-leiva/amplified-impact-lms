# The Nine Pages, The Boxes And The Tags

How We Work has nine pages, in this order. The keys are the names the Brain File uses.

| Page | Key | Boxes |
|---|---|---|
| Who We Are | `who_we_are` | 10: `what_we_do`, `who_we_serve`, `where_we_work`, `team_size`, `brokerage`, `tools`, `business_comes_from`, `goals`, `hours`, `known_for` |
| Team And Roles | `team_and_roles` | 2: the roster and the roles. Both are counted from the people list. Never write them as lines. |
| Owner's Desk (Chief Of Staff) | `owners_desk` | 5 |
| Money | `money` | 5 |
| Lead Sources | `lead_sources` | 5 |
| Marketing | `marketing` | 5 |
| Transactions | `transactions` | 5 |
| Listings | `listings` | 5 |
| Recruiting | `recruiting` | 5 |

## The Five Boxes On Every Part Page

1. **What It Does** (`what_it_does`)
2. **How Often** (`how_often`)
3. **Who's In Charge** (`in_charge`): one named person
4. **What Good Looks Like** (`good_looks_like`)
5. **Good Work Example**: the photo of the finished plate. It is earned only when the owner picks an example for that page's slot.

Each part page also shows **Where It Lives**, the tools that part runs on, filled from the connected tools list. It is not scored and nobody is asked about it.

## Who We Are

The ten boxes answer the open items in About My Business, mostly from the website. About My Business itself is never edited.

"Who we serve" is written as property and deal types, never as kinds of people. Website wording that describes people by a protected class is rewritten as property and deal types, and the rewrite is noted in `where`.

The brand (colors, fonts and the logo's address) is captured on this page from the website. It is shown to the owner once as "does this match?". The brand files themselves are saved in Week 4.

## Team And Roles

Two tables.

- **People:** a name and a role for each team member. No phone, email, pay or anything about how someone performs.
- **AI Employee Roster:** name, job, person in charge, runs when, status, last checked. Fill it from the installed skills and the scheduled tasks. It starts in Week 3 and gains a row every week.

## The Tags

| Tag | The Rule | What The Line Shows |
|---|---|---|
| Found | The team wrote it down, in a source dated inside the last 12 months | The source and where in it |
| Guessed | Worked out from behavior (calendar, email), from an old or undated document, or from one weak signal | One sentence that starts with "Because" |
| Conflict | Two written sources say different things | Both, quoted, with their sources |
| Missing | Nothing found | The question to ask |

After Confirm a line is **Confirmed** (the owner agreed), **Corrected** (the owner changed it) or **Not Yet** (the business does not do this today).

The script enforces the hard rule. A line from the calendar or from mail is never Found, whatever you call it. A line from an undated source, or one older than 12 months, is demoted to Guessed. A Found line with no `where` is demoted. A guess with no "Because" is refused.

## Scoring

Found, Confirmed, Corrected or Not Yet earns 1 point. Guessed earns half. Conflict or Missing earns 0. A page's score is its points over its boxes. The brain score is the average of the nine pages. Not Yet earns the point because the brain now knows the truth; the hole is in the business, so it shows under Nobody Runs This Yet. A starter Morning Note earns half its box until a real note replaces it.

The number that matters this week is the gate, not the percent. **Ready For Morning Brief** needs all five:

1. The roster is confirmed.
2. Every part has a named person or "Nobody yet".
3. The Owner's Desk page is signed.
4. A Morning Note is picked. A starter counts.
5. What Needs The Owner has at least three confirmed rules.

The report shows the gate and the open boxes. It does not grade the team.

## Good Work Slots

Fixed: Morning Note, Team Update, then one each for Money, Lead Sources, Marketing, Transactions, Listings and Recruiting. Week 3 fills the Morning Note. Each other slot fills in the week its part is taught.

## What Needs The Owner

Rules in three groups: Always Bring Me, Only When, Leave Out Of My Brief. Plus Ask Them First, filled in from Who's In Charge. The owner picks from the menu of eight in `assets/owner-rules-menu.json` and may type one.

## Lines We Never Cross

The same starting block for every team, from `assets/lines-we-never-cross.json`: fair housing, texting consent, draft only until Week 7, and never a wire or account number. The owner taps keep, add or strike. The Morning Brief and every later skill reads the kept lines.

## How We Sound

Drafted from the sent mail already read: tone, openers, sign-offs, words they use, words never seen, and three real samples with every client detail swapped for a placeholder. If a voice profile QUICK CARD already exists in AI Office or the Project, use it and skip working out the voice from email. The Morning Brief note is written this way.
