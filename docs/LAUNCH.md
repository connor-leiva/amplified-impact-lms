# Launch runbook

Everything between a green Gate 8 and a cohort using the product. Gates 0–8 are automated and
green; what is here is the part that needs an account, a credential or a person's judgement, and
cannot be done from a build machine.

Work top to bottom. Each step says what breaks if it is skipped, because several of them fail
silently rather than loudly.

---

## 1. DNS for Resend — do this first, before any real invite

**What breaks:** your own DMARC policy quarantines every sign-in link you send.

Your zone has `_dmarc` set to `p=quarantine` and **no SPF record**. So mail that is not DKIM-signed
and SPF-aligned for `amplifiedimpact.io` goes to spam — including the magic-link email that is the
only way into the console. There is no fallback password, so a learner who cannot receive that email
cannot get in at all.

1. Resend dashboard → **Domains** → add `amplifiedimpact.io`.
2. It gives you three records: a DKIM `TXT` (`resend._domainkey`), an SPF `TXT` on the subdomain it
   nominates, and usually a `MX` for bounce handling.
3. Add them at GoDaddy. **Add only; change nothing that is already there** — in particular leave the
   existing `_dmarc` TXT, the apex `A`, the `www` CNAME and the `_domainconnect` records alone. The
   Name field takes just the label (`resend._domainkey`), because GoDaddy appends the domain.
4. Wait for Resend to report the domain verified.
5. Send yourself one test invite before inviting anyone else, and check it lands in the inbox rather
   than spam.

## 1b. The bare domain: `amplifiedimpact.io/<path>` must reach www (D-133)

**Today the apex is broken for every path but `/`.** `amplifiedimpact.io` has an `A` record pointing
at GoDaddy's forwarding service (3.33.251.168 and 15.197.225.128). It 301s `/` to
`https://www.amplifiedimpact.io` and answers **404** for everything else, so a typed or shared
`amplifiedimpact.io/pricing`, `/team-build`, `/free` or `/forum?src=qr` breaks. (`/forum-qr.svg`
encodes the `www` address, section 8, so the printed QR code itself works.)

**The service now answers the apex itself.** `apps/api/src/routes/apex.ts` 301s any request whose
`Host` is the apex to `https://www.amplifiedimpact.io` with the same path and query string (308 for a
method other than GET or HEAD). The apex is `MARKETING_HOST` without its `www.`, so no new variable.
It does nothing until apex traffic reaches Railway, which takes one of these, at the DNS host:

**A. Point the apex at Railway (this is what the code is for).**
1. Railway → **web** → Settings → Networking → **Custom Domain** → add `amplifiedimpact.io`.
   Railway shows a `CNAME` target (a `*.up.railway.app` host) and a `TXT` verification record; both
   are required. Railway's docs cap the Hobby plan at 2 custom domains per service, and production
   already uses 2 (`learn`, `www`), so this needs a plan that allows a third.
2. At the DNS host, put that `CNAME` on the root (`@`) as a flattened CNAME or ALIAS, and add the
   `TXT`. Railway's docs say it supports only CNAME flattening and dynamic ALIAS records at a root,
   and list GoDaddy among providers without them. If GoDaddy cannot do it, move the nameservers to
   Cloudflare (it imports the existing records; check every `MX`, `TXT`, DKIM and `_dmarc` record
   made it across before switching) and use a CNAME on the root there.
3. Remove GoDaddy's forwarding for the apex and its old `A` records, so the root answers only from
   Railway.
4. Check, each answering `301` with a `location` that keeps the path and query:

   ```bash
   curl -sI https://amplifiedimpact.io/pricing
   curl -sI "https://amplifiedimpact.io/forum?src=qr"
   ```

**B. Or keep the redirect at the DNS host**, with no Railway change: any redirect that keeps the
path and query (a Cloudflare Redirect Rule from `amplifiedimpact.io/*` to
`https://www.amplifiedimpact.io/${1}` with the query string preserved, or GoDaddy's own forwarding
if it offers a keep-the-path option). Check it with the same two `curl` lines.

## 2. Secrets on the Web service

**What breaks:** `EMAIL_FROM` and `RESEND_API_KEY` missing means every invite silently goes to a log
file while the admin console still shows "Invite sent to …". The `S3_*` set missing means every
download 500s.

Railway → **web** → Variables:

| Name | Where it comes from |
|---|---|
| `RESEND_API_KEY` | Resend → API Keys |
| `RESEND_WEBHOOK_SECRET` | D-263, the Email Log's delivery, opens and clicks: Resend → Webhooks → Add endpoint `https://learn.amplifiedimpact.io/api/webhooks/resend` with `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.opened` and `email.clicked`, then its signing secret (`whsec_…`). Until it is set the endpoint answers 503 and Resend retries; the log reads as before. Opens and clicks also need the domain's open and click tracking on in Resend |
| `EMAIL_FROM` | an address at the domain you verified in step 1 |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | the bucket's **Credentials** tab |
| `S3_URL_STYLE` | optional: `path` (the default) or `virtual`. The bucket's Credentials tab says which URL style it takes: Railway's buckets created since its move to virtual-hosted URLs want `virtual`. Production's `skills` bucket takes `path` (the pre-deploy uploads through it) |
| `COHORT_OBSERVER_EMAILS` | optional (D-271): comma-separated addresses that each get one copy of every cohort-wide email per cohort send, never a sign-in, password, invite, nudge or receipt email. Used only until a list is saved in Admin › Environment Flags › Cohort observer emails, which wins (a saved empty list sends no copies). Not a secret |
| `SMS_ENABLED` | D-290, the opt-in confirmation text, and a session reminder text an Owner or Admin scheduled under Cohort, Texts. `true` turns on sending; anything else (or unset, the default) logs what would have been sent and calls Twilio for nothing. Consent storage, GoHighLevel tagging, STOP/START and scheduling still run. Set the three `TWILIO_*` first, then this. A text still needs the Messaging Service's campaign to be able to send; the app does not check that itself |
| `TWILIO_ACCOUNT_SID` | D-290: Twilio Console → Account Info, the Account SID (`AC…`) |
| `TWILIO_AUTH_TOKEN` | D-290: Twilio Console → Account Info, the Auth Token. Also what checks every webhook's `X-Twilio-Signature`: until it is set both webhooks answer 503 and Twilio retries |
| `TWILIO_MESSAGING_SERVICE_SID` | D-290: Twilio Console → Messaging → Services → the Amplified Impact service, its SID (`MG…`). Texts go from the service, never a From number. On that service → Integration: **Incoming Messages** → Send a webhook, `https://learn.amplifiedimpact.io/api/webhooks/twilio/inbound`, HTTP POST; **Delivery Status Callback** `https://learn.amplifiedimpact.io/api/webhooks/twilio/status`. Keep Advanced Opt-Out on: Twilio sends the STOP, START and HELP replies, the app sends none |

`DATABASE_URL`, `SESSION_SECRET`, `APP_URL` and `VITE_DATA_SOURCE` are already set. Leave them.

**Check the Library after a deploy** (D-122), with no sign-in and nothing secret in the answer:

```bash
curl https://learn.amplifiedimpact.io/api/health/library
```

`"ok": true` means every skill row is published, every ZIP is in the bucket, and a real download
link for a paid skill (the same presign the Skill Library uses) answered. `error` names the step that
failed: `storage-missing` (an `S3_*` variable), `list-failed`, `presign-failed` or `fetch-failed`;
`link.status` 403 on a resolving bucket usually means the URL style is wrong for it.

**`VITE_DATA_SOURCE` is still `fixture`.** The live site is the prototype demo running from
localStorage — which is deliberate and useful, but it is not the product. Flip it to `http` when you
are ready for the database to be the source of truth, and redeploy: `VITE_*` variables are read at
**build** time, so a change does nothing until a new build runs.

## 3. The two other environments

**What breaks:** three of Gate 9's four automated checks measure against `demo`, and neither
`post-deploy.yml` nor the Lighthouse budgets can run without it.

```bash
railway environment new staging
railway environment new demo
```

Then, per environment: `railway config plan` → read the diff → `railway config apply`.
`.railway/railway.ts` already describes all three, carries no secrets (every one is `preserve()`, so
`apply` cannot overwrite a credential) and gives `demo` no database and no bucket — it runs the
fixture source, so there is nothing to persist and nothing to leak.

Set the `preserve()` secrets once per environment in the dashboard. **`APP_URL` matters more than it
looks:** with it unset the scheduler commits its ledger rows and delivers nothing, and the ledger
then suppresses the retry (D-025). `railway.ts` declares it for all three.

Turn **Wait for CI** on for every environment's `web` service.

## 4. Branch protection

**What breaks:** nothing enforces that the gates ran before a deploy.

GitHub → Settings → Branches → protect `main`:

- Require status checks: `quality`, `api`, `goldens`, `compliance`
- Require one approving review
- Disallow direct pushes and force pushes

Then Gate 9's fourth automated check: push a deliberately failing commit to a scratch branch, merge
it to a scratch environment with Wait for CI on, and **screenshot Railway skipping the deployment**.
That screenshot is the only evidence the setting does anything.

## 5. Backups, and one restore

**What breaks:** you find out whether backups work on the day you need them.

Railway → **Postgres** → enable volume backups, daily, 7-day retention. Then restore one into
`staging` and sign in. Gate 9 asks for this because an untested backup is a guess.

## 6. Launch data

**What breaks:** running the wrong seed puts fourteen invented learners with plausible addresses
into production, one `remindMembers` click from being mailed.

```bash
pnpm --filter @ai/api db:seed:prod -- --owner-name "Your Name" --owner-email you@amplifiedimpact.io
```

That loads §9.5's launch seed only: the Amplified AI Accelerator's nine AI Employees (cohort `dec26`
and its sixteen sessions, D-110), the price list, the reminder toggles, the permission matrix and one
Owner. No learners, teams, requests or activity.

**Run it before the first sale reaches the webhook.** The seed refuses a database that already has a
`users` row, and every paid order writes its buyer into `users` (D-078). After the first purchase it
can no longer run as it is (D-106 lists this as open).

**The curriculum does not depend on it.** Every deploy's pre-deploy command runs, after the
migrations, `pnpm --filter @ai/api db:curriculum:ensure`. It makes sure the AI Accelerator's
curriculum is there (cohort `dec26`, its sixteen sessions, the nine course modules and the copy
strings) and **never overwrites it** (D-173). A database that has never had the course gets it whole
from the one-time seed (`packages/core/seed/`); one that has it gets no new course row, so a week
deleted in the builder stays deleted. A row that exists keeps every value it has. The one thing it
adds to an existing row is a column D-173 introduced (a module's course words, a session's kind)
while that column is still empty, so the first deploy with D-173 gives production's rows their words
and every later deploy writes **0 rows**. The curriculum write never touches users, teams, progress
or staff. The one learner this same command can add is the test member below, and only when its
variables are set. The Owner, the price list and the reminder toggles still come only from `db:seed:prod`.

**Right after ensure, the same command runs each one-time data step once (D-175).** The first two are
Connor's Nov 17 release plan (Week 0 due Mon, Nov 30, and Weeks 1 to 8 Scheduled at their live builds,
12:00 PM MT) and D-175's copy strings (what a locked week says, the pre-launch preview's line). A step
changes only rows still as the seed left them; a row staff already changed is left alone, and the
deploy log says `Left as it is: <id> (...). Finish it in the builder.` Each change is an audit row
(`curriculum.migrate`), and `data_migrations` records each step so it never runs twice.

**A test learner, when its variables are set (D-200, D-202).** The same `db:curriculum:ensure`
command then runs one more step. It reads `SEED_TEST_MEMBER_EMAIL`, `SEED_TEST_MEMBER_PASSWORD`,
optional `SEED_TEST_MEMBER_NAME` (default "Connor Test") and optional `SEED_TEST_MEMBER_KIND` from
the **web** service, which is the service the API runs as. If the email or the password is unset
or empty, the step writes nothing and logs nothing. Kind unset is a Utah Life learner.
`accelerator` is an Accelerator learner.

With the kind unset, and no user with that email, it creates one verified learner the way a
verified access-group address gets an account (`createGroupMember`, then `recordVerified`), sets
the password the way Set Password does, and writes one audit row (`user.seed`, actor
`system:seed-test-member`, the email only). The learner is not staff. Utah Life follows from the
address's domain. It does not insert an order or a plan, and it does not send email or sync to
GoHighLevel or Stripe. If a user with that email already exists, it logs one line and writes nothing.

With `SEED_TEST_MEMBER_KIND=accelerator` the address does not have to be on a group's domain. The
step writes the account, the paid order and the plan a full Accelerator purchase writes, with no
Stripe id and no amount, then flags the user `is_test` and `early_access` (migration
`0031_test_accounts`). The seat count, the cohort's enrollment number, the Tiers revenue line and
the Accelerator's collected total leave the account out. Early access opens the course and its
weeks before Preview opens and before each week's date. Checks and Mark step done save, because
the account is a learner. Nothing is emailed and nothing is copied to GoHighLevel. If that address
already has a user, a later deploy only fills in a missing flag or enrollment and does not change
the password. The log never contains the address or the password.

Set the variables on **web**, then redeploy. Railway runs the pre-deploy command on a deploy,
before the new process starts, so a restart of the deployment that is already running does not
run the step. The pre-deploy command string does not change. After the account exists, remove the
variables. The next deploy then writes nothing.

**A regular buyer for smoke tests, on a local or staging database only (D-249).** The test learner
above is `is_test` and `early_access`, so it sees the course before Preview opens and every week
before its date, and the v3 and v6 flags count it as on. It cannot show what a buyer sees. This
command can:

```bash
SMOKE_BUYER_PASSWORD='<a password of 10+ characters>' pnpm --filter @ai/api db:smoke-buyer -- --email you+smoke@example.com --name "Smoke Buyer"
```

It writes the paid order (no Stripe id, no amount) and provisions it with `provisionOrder`, the
webhook's own function. The result is the same team, seats, Team tier owner, account and plan a
purchase gets. It holds the invite, so no email goes out. Then it sets the password the way Set
Password does. The account is active, and it is not `is_test` or `early_access`. Run twice, it
writes nothing. Run on an existing learner, it adds what a buyer has and that learner lacks: a live
plan, this password, active status.

It refuses a staff address, the seeded test learner and anyone seated on another owner's team. It
reads the password from `SMOKE_BUYER_PASSWORD` only, never a flag, and prints the address but never
the password.

**It never runs against production.** A regular buyer takes a founding seat and counts in enrollment
and revenue. So it refuses a database named `railway` (D-019) unless `RAILWAY_ENVIRONMENT_NAME` is
exactly `staging` or `demo`, the non-production environments `.railway/railway.ts` defines. This is an
allowlist, and the match is exact. Any other value is refused: unset, empty, `production`, `prod`, a
typo, or `Staging` / `staging ` (with a space). It always refuses `RAILWAY_ENVIRONMENT_NAME=production`,
whatever the database is called.

- **Locally:** point `DATABASE_URL` at your own database.
- **On staging,** whose database is almost certainly named `railway` too (Railway's default), run it inside the staging environment, so
  Railway sets `RAILWAY_ENVIRONMENT_NAME=staging`. For example:
  `railway ssh --environment staging --service web`, then the command above from the app's
  directory.

Use an address you can read. Staging sends this account the program's reminder emails, as it would
a buyer.

**The pre-launch preview opens only when its date is set**, in the console: Build › Curriculum › a
course week › Course settings › Release plan › Preview opens. Until then there is no preview, and
Week 0 opens with Week 1 at the first live build.

**The Owner comes with the deploy too (D-129).** Next, the pre-deploy command runs
`pnpm --filter @ai/api db:owner:ensure`. It adds the console's Owner, `DEPLOY_OWNER` in
`apps/api/src/db/seed.ts` (Connor Leiva, `connor@springb.com`), and the staff role matrix if that
table is empty, to a database that has no Owner. On every later deploy it writes nothing. If the
database already has a different Owner, or the address already signs in as another account, it logs
one line saying so, writes nothing, and exits 0, so the deploy goes on. It never prints the name or
the address. It writes no learner, team, order, plan, seat, progress, course, price or reminder row.
The Owner is in the code, not in a variable, so a stray `OWNER_EMAIL` cannot change who owns
production; to change it before it exists, change `DEPLOY_OWNER` in a pull request, and after it
exists, from Staff & Roles in the console. Then sign in at `https://learn.amplifiedimpact.io/sign-in`
with that address: the link lands on `/admin`, and `/course` shows Week 0 to Week 8 as a staff
preview.

**The Owner by hand.** The same thing, for any address, for anyone with production's `DATABASE_URL`
in their own shell (nothing here sets or prints it):

```bash
pnpm --filter @ai/api db:owner -- --owner-name "Your Name" --owner-email you@amplifiedimpact.io
```

It adds only the Owner, the one account that can sign in to the console, and the staff role matrix
if that table is empty. It writes no learner, team, order, plan, progress, course, price or reminder
row. The two flags have no defaults and are never read from the environment. It names the address
before writing, refuses (writing nothing) if a different Owner exists or the address already signs
in as someone else, and run twice with the same address writes nothing the second time. Then sign in
at learn with that address.

**The pre-deploy command is set in Railway, by hand.** Railway does not read `.railway/railway.ts`
on deploy (only `railway config apply` does), so a push never changes it. It is the web service's
**Pre-deploy Command** (Railway → **web** → Settings → Deploy), and it must be exactly:

```bash
pnpm --filter @ai/api db:migrate && pnpm --filter @ai/api db:curriculum:ensure && pnpm --filter @ai/api db:owner:ensure && pnpm --filter @ai/api skills --upload
```

`.railway/railway.ts` holds the same string, and a test pins it there; change the dashboard and the
file together. The third step is the Owner (above). The last step is the Library upload (section 8,
step 3), which needs the bucket.

**The course is changed in the curriculum builder, never by a script (D-173).** The database is
the course's source of truth; each builder save is audited. There is no overwrite path left:
`pnpm --filter @ai/api db:curriculum` (by hand) now does exactly what the deploy's
`db:curriculum:ensure` does, inserting only what is missing, so running it can't move a session back
to its old time, drop its Zoom link, attendance or replay, or revert a module edited in the builder.

The owner flags have **no defaults and are never read from the environment** — they name the only
account that can sign in, and a value inherited from a shell is how production ends up owned by an
address nobody controls. Running the script bare fails with usage, which is the safety property
rather than a bug.

Optional: `--instructor "Name"` if the Owner is not the one teaching, and `--cohort <id>`.

Then, in the console: upload skill files and resources through the Vault and the Builder, invite
staff from Staff & Roles, then invite learners and teams.

## 7. Rotate the database password

The Postgres public URL was pasted into a chat transcript during development. Rotate it from the
Postgres service once you no longer need a developer connecting from outside Railway.

---

## Gate 9's manual sign-off

Product-owner judgement, comparing production side by side with `design-reference/`:

- [ ] Every screen in SCREENS §3 and §4 at 1440, 1024 and 390, in light and dark
- [ ] Times correct for an ET, CT and PT viewer
- [ ] Brand: the "ai academy" lockup (reversed in dark theme) and the collapsed-rail favicon, and
      no masked region in parity (D-031)
- [ ] Backup restore tested
- [ ] `DECISIONS.md` lists every approved deviation and there are no others

## Gate 8's four manual checks

These need real providers and a deployed site, so no test can stand in for them:

- [ ] A real invite email arrives and its link signs in
- [ ] A real file uploads to the bucket and downloads
- [ ] A real replay plays with captions and chapter seeking
- [ ] Join opens Zoom in a new tab only inside the window

---

## Known open items

Three things are deliberately unfinished, each recorded with its reasoning:

**D-022 — the per-employee resource key.** `EmployeeDetail.vm.ts` derives a file name from the
admin-typed title and that derivation is **not injective**: "Session 1 Slides" and "Session 1:
Slides" both give `session-1-slides.pdf`. The storage layer mints `uploads/YYYY/MM/<uuid>.<ext>`.
The two namespaces cannot be reconciled on the web side alone, because `ModuleResource` has no key
field. **This is why the upload route has no caller** — it mints a key and nothing can hand that key
to `uploadResource`, which takes no `storageKey`. Deciding it is a prerequisite for the Vault drop
zone writing to the bucket.

**The 25 MB upload cap does not bind the PUT.** SigV4 does not sign `Content-Length`, so the cap
guards the *request for a URL*, not the upload itself. Closing it needs a bucket-side policy rather
than application code.

**§8.3's Zoom webhook** (`recording.completed` → download → publish replay) is not built. The phase
file marks it optional, and `publishReplay` would need the argument change D-022 defers.

Two copy decisions are also still open, both flagged for you rather than guessed at: the four
authored email strings ("This invite expires in 7 days.", "Accept Invite", "Open Admin Console",
"Open Team Hub"), and whether the weekly digest's "…what to review before Thursday" should derive
from `Cohort.cadence` instead of being fixed to the December cohort's rhythm.

---

## 8. The offer launch (Forum, Nov 13 to 15)

The carts, the webhook and the accounts are built (DECISIONS.md D-073 to D-082, proposed). What is
left needs an account, a credential or a person. Grokbok's part is in `docs/STRIPE-HANDOFF.md`.

**Before Thursday, Nov 12**

1. Migrate: `pnpm --filter @ai/api db:migrate` (migration 0006 adds `orders`, `stripe_events`,
   `accounts`, `plans` and `skills`; 0008 lets them hold the Agent Plan, D-106). The deploy's
   pre-deploy command (section 6, set in Railway by hand) already runs it, then the curriculum,
   then the Owner.
2. Railway → **web** → Variables. **The test-mode values go in by Wednesday morning, and the live ones
   on Thursday after Spring confirms the prices.** Paste each secret straight from Stripe into
   Railway, never into chat:

   | Name | Value |
   |---|---|
   | `STRIPE_SECRET_KEY` | the restricted key `website-checkout` (`rk_test_…`, then `rk_live_…`) |
   | `STRIPE_WEBHOOK_SECRET` | the endpoint's `whsec_…`, same mode as the key |
   | `OFFER_OPEN` | `true` when the carts open; anything else shows "The carts open soon" |
   | `FOUNDING_CLOSES_AT` | optional; defaults to `2026-11-30T23:59:00-07:00` (Mon, Nov 30, 11:59 PM Mountain) for the AI Accelerator and the Team Plan (D-104) |
   | `PAYMENT_LINK_COHORT_FULL`, `PAYMENT_LINK_COHORT_TWO_PAY`, `PAYMENT_LINK_INSIDERS_YEAR`, `PAYMENT_LINK_INSIDERS_MONTHLY`, `PAYMENT_LINK_TEAM_UPTO15_PREPAY`, `PAYMENT_LINK_TEAM_16TO40_PREPAY` | Ampy's Payment Links, the only way to buy since D-104; an unset one shows "Opens soon." |
   | `PAYMENT_LINK_AGENT_MONTHLY`, `PAYMENT_LINK_AGENT_YEARLY` | the Amplified Agent Plan's two links, $79 a month and $790 a year, first charge Jan 4, 2027 (D-106). Paste the URLs from Stripe; the code holds only these names |
   | `INTAKE_URL_COHORT`, `INTAKE_URL_MEMBERSHIP`, `INTAKE_URL_AGENTS`, `INTAKE_URL_AGENT_PLAN` | Sarah O.'s intake forms for the AI Accelerator, Amplified Insiders, the Team Plan and the Agent Plan; without them the welcome page says the form comes by email |
   | `CALENDAR_URL_BUILDS`, `CALENDAR_URL_OFFICE_HOURS` | optional; the thank-you pages' "add to calendar" buttons (D-105). Unset, they download the site's own files, `https://www.amplifiedimpact.io/calendar/builds.ics` and `/calendar/office-hours.ics` (the course's dates, 1:00 PM Central, no join link) |
   | `TEAM_CALL_URL` | optional; where "Let's talk" goes for a team over 40 agents (D-105). Unset, an email to support@amplifiedimpact.io |
   | `INVITES_FROM` | optional; defaults to Mon, Nov 16, 8:00 am Central |
   | `STRIPE_PORTAL_LOGIN_URL` | the billing portal's login page, where members cancel themselves; Manage Billing falls back to it |
   | `STRIPE_PORTAL_CONFIG_LOCKED` | the `bpc_…` id of the portal configuration with cancelling off, from Grokbok (`docs/STRIPE-HANDOFF.md` § 4) |

   The boot log line `offer configuration` says what is on and the key's mode (`test` or `live`),
   never a value.
3. The skills load on every deploy: the pre-deploy command (section 6) ends with
   `pnpm --filter @ai/api skills --upload`. It puts every skill's ZIPs (the 36 skills in
   `SKILL_CATALOG`, Morning Brief's Grok Bot template among its files, D-108) and the 16 Grok Bot
   templates' (`GROK_TEMPLATES`, D-100) in the bucket, then writes the `skills` rows that differ from
   the two catalogs. Repeated, it uploads the same bytes under the same keys (122 files, 4.4 MB) and
   changes **0 rows**; it checks every ZIP before uploading any, and never touches users, teams or
   progress.

   **The bucket.** Production's is the Railway bucket `skills` (created 2026-11-11), and web's five
   `S3_*` variables are references to it (section 2), so nobody copies a value by hand. Without them
   the step stops the deploy with the missing name in the log, and the previous version keeps
   serving; every Skill Library download also needs them, because the download route hands out a
   five-minute link to the file in the bucket.

   Run it by hand the same way. Without `--upload` it writes only the rows and needs only
   `DATABASE_URL`. Change a skill's set or make it free in `packages/core/src/skills.ts` first, and a
   template's in `packages/core/src/grok-templates.ts`; the next deploy carries it. Free today
   (D-115): AI Brain Setup, AI Brain Tune-Up, Perfect Week and Inbox and Meeting Follow-Through, the
   free five with the voice profile, which is a guide. No Grok Bot template is free.
4. Print `/forum-qr.svg` (it encodes `https://www.amplifiedimpact.io/forum?src=qr`). It decodes at
   3 cm; scan the printed one on an iPhone and an Android, on cellular.

**Before Monday, Nov 16: the switch to http mode.** Buyers sign in to the platform, and the platform
has no sign-in while `VITE_DATA_SOURCE` is `fixture` (section 2). Until it is `http`, every owner
invite is **held**, not sent: the accounts exist and the invites go out by themselves on the first
deploy in http mode (after `INVITES_FROM`). Resend's DNS (section 1) has to be done first, or the
invites land in spam.

**By hand, when needed**

- Re-run one order's provisioning: `pnpm --filter @ai/api provision --order <order id>`. Add
  `--invite-now` to send the owner's invite before `INVITES_FROM`. Running it twice changes nothing.
- A Tap to Pay sale at the table never reaches the website: set up the buyer's account and tags by
  hand that night, as Grokbok's handoff section 9 says.
- The 11th cohort sale goes through and logs `cohort seat 11 sold … book a tech assistant`.

## 8b. The guided setups are behind sign-in (D-151)

The web build writes every skill's full guided setup to `apps/web/dist-private/skill-guides.json`, outside
`dist/`, and the API reads it at boot. A deploy whose build skipped it answers 503 on
`/api/skill-guides/:page` and logs `skill guides: the build wrote no dist-private/skill-guides.json`.
To check a deploy, sign in on learn and open `/skill-library/perfect-week`. A free account sees every step.
Signed out, the www page shows the steps' titles only. Migration `0013_course_guide_links` runs in the
pre-deploy step, like every migration.

## 9. Continue With Google on the sign-in screen (D-139)

The button stays hidden, and `/api/auth/google` answers 404, until both keys are on the Web service.
Nothing else needs to change, and deploying before the keys exist is safe.

1. **Create the client.** In Google Cloud, go to **APIs & Services → Credentials → Create credentials →
   OAuth client ID**, with type **Web application**.
   - **Authorized redirect URI:** exactly `https://learn.amplifiedimpact.io/api/auth/google/callback`.
   - **Consent screen:** the scopes are `openid`, `email` and `profile`, which are non-sensitive, so
     no Google review is needed. Add `amplifiedimpact.io` as an authorized domain.
2. **Add the keys in Railway.** Under **Variables** on the Web service, add `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`. `APP_URL` is already set, and the redirect URI is built from it.
3. **Check it.** After the deploy, `https://learn.amplifiedimpact.io/api/auth/providers` answers
   `{"google":true}` and `/login` shows the button. Sign in with a Google account whose email
   already has an account. An address in an access group's domain (D-148, D-149: `liveutah.com`)
   that Google has verified is signed up and in. Any other email gets "We couldn’t find an account
   for that email…"; nothing is created.
