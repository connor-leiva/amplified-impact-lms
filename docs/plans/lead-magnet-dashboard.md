# Plan: Lead Magnet dashboard for Spring

**Status:** PLANNING ONLY. Nothing here is built, approved or scheduled. No code, migration, route, variable or database row changes with this document.
**Asked for by:** Connor, 2026-12-05.
**For:** Spring Bengtzen, who promotes the five free Amplified Impact skills through ManyChat DM automations on her social channels, and wants to see how they perform without asking for a site analysis.
**Needs from Connor before any build:** approval of the proposed route (section 5), answers to the open questions (section 6), and a DECISIONS.md entry for each phase, as CLAUDE.md requires for anything the mockup does not have.

> This repository is public. This plan holds no secret, no lead's name or address, and no id that is not already in the repo. Keep it that way in every follow-up.

---

## 0. What exists today (findings)

| Area | What the repo has | Where |
|---|---|---|
| The five free skills | D-115's "free five", in Spring's order: AI Brain Setup, Sounds Like You (the voice profile guide), AI Brain Tune-Up, Perfect Week, Inbox and Meeting Follow-Through. Four are skills (`FREE_SKILLS`); Sounds Like You is a guide that is listed with them. | `packages/core/src/skills.ts` (`FREE_SKILLS`), `apps/web/src/library/content.ts` (`FREE_FIVE`), `apps/api/src/integrations/ghl.ts` (`FREE_SKILL_SOURCES`) |
| Their pages | `https://www.amplifiedimpact.io/<slug>` for each slug below. A trailing slash 301s to the page with the query string kept ("ManyChat's `?src=`"). | `apps/api/src/routes/guides.ts`, `guide-list.ts` |
| Google Analytics 4 | Tag `G-TSQ5YB5BCP` (public id) on the www marketing pages only, never on learn or the admin console. Sends `page_view`, `begin_checkout`, `clarity_call_click` and `purchase`. No `generate_lead` or sign-up event. No GA4 Data API code, dependency or credential anywhere. | `apps/web/public/analytics.js`, `apps/api/src/lib/analytics.ts`, DECISIONS.md D-155 |
| Sign-ups ("downloads") | Every free skill's opt-in posts to `POST /api/<slug>` and stores one row in `ai101_waitlist` with `source = <slug>`, `created_at` (epoch ms) and an optional `src` attribution tag. Unique on (email, source): a second sign-up for the same skill by the same address is a no-op. | `apps/api/src/routes/ai101.ts` (`SIGN_UP_FORMS`), `apps/api/src/db/schema.ts` (`ai101Waitlist`) |
| Source capture | Only `?src=`: the page script reads it from the URL and posts it; the server keeps it if it matches `^[a-z0-9_-]{1,32}$`. The GHL sync turns it into a tag (`ig` to `src-ig`, `qr` to `src-qr`, none to `src-direct`, anything else to `src-other`). **No `utm_*` parameter is stored anywhere.** The no-JS form has no hidden `src` input, so a no-JS sign-up loses it. | `apps/web/src/guides/main.ts` (`readSrc`), `apps/web/src/ai101/main.ts` (the voice profile's), `apps/api/src/integrations/ghl.ts` (`SRC_TAGS`, `srcTag`) |
| What a sign-up unlocks | The four free **skills** (D-151): a free account by sign-in link, then the guided setup in learn at `/skill-library/<slug>`. Each open is recorded per user, skill and day. **Sounds Like You** (D-040): the gated steps on the same www page; nothing after the sign-up is recorded first-party. No free-skill ZIP is a public download any more. | `apps/api/src/billing/self-serve.ts`, `apps/api/src/routes/skill-guides.ts` (`recordSkillOpen`, `learner_events` `skill_open`), `skill_opens_daily` |
| Paid purchases | `orders` (plans: `status`, `paid_at`, `email`, `amount_total`, `origin`, its own `src` and `campaign`) and `skill_purchases` (single $37 skills: `email` or `user_id`, `purchased_at`, `refunded_at`). Joinable to a sign-up by lowercased email. | `apps/api/src/db/schema.ts` |
| GoHighLevel | The app is the only writer into the location in Railway's `GHL_LOCATION_ID`. D-134 records it as Spring's until Connor moves it to Amplified Impact's own sub-account `zOlf5CRngJoWhUnZRHvn` (D-135, D-136). The SMS sync runs only when the variable is that id. Free-skill sign-ups get `ai-lead-free-skills`, their source tag and their `src-*` tag. Nothing in the repo reads from or writes to ManyChat. | `apps/api/src/integrations/ghl.ts`, `ghl-location.ts`, `apps/api/src/jobs/ghl-sms.ts` |
| Existing insights screens | Cohort › Insights (D-278: tiles, a Range select, views, drawers), Revenue › Summary (D-269), Revenue › Usage (D-166: filters, six tiles, a "Sign-ins per day" bar chart drawn in CSS with `role="img"` and a sentence `aria-label`, a By-workspace table), People › Utah Life's "Most opened" (D-268). All use the R2 kit. | `apps/web/src/routes/admin/cohort/CohortInsights.tsx`, `apps/web/src/routes/console/Usage.tsx`, `apps/web/src/components/r2/` |

**I could not read GoHighLevel live.** This session has no GHL connector, and the only GHL credential the app has is its sync token in Railway, which this plan did not touch. Everything above about GHL is from the repo.

### The five, with their real slugs

| # | Free skill (Library title) | Slug | Page | What a sign-up unlocks |
|---|---|---|---|---|
| 1 | AI Brain Setup | `ai-brain-setup` | `/ai-brain-setup` | Free account, guided setup in learn |
| 2 | Sounds Like You: Your AI Voice Profile | `voice-profile` | `/voice-profile` | Gated steps on the same page |
| 3 | AI Brain Tune-Up | `ai-brain-tuneup` | `/ai-brain-tuneup` | Free account, guided setup in learn |
| 4 | Perfect Week | `perfect-week` | `/perfect-week` | Free account, guided setup in learn |
| 5 | Inbox and Meeting Follow-Through | `inbox-meeting-follow-through` | `/inbox-meeting-follow-through` | Free account, guided setup in learn |

---

## 1. Metrics

Every figure names its source on screen ("From Google Analytics" or "From our records"), as Revenue › Usage does. A figure with no source reads "Unavailable", never an estimate.

| Metric | Definition | Source | Available |
|---|---|---|---|
| **Visits** | Sessions whose landing page is one of the five pages, on `www.amplifiedimpact.io`. | GA4 `sessions` by `landingPage` | Phase 3 |
| **Visits by source, medium and campaign** | The same sessions split by `sessionSource`, `sessionMedium`, `sessionCampaignName` and `sessionManualAdContent` (utm_content). | GA4 | Phase 3 |
| **Link clicks** | GA4 cannot see a click inside ManyChat; it sees the visit the click opens. So "link clicks" here means visits with `utm_medium=dm`. Exact click counts are in ManyChat's own analytics. A first-party click count is an option (Phase 4). | GA4 (proxy), ManyChat (exact, outside the app) | Phase 3 (proxy) |
| **Free-skill page views** | `screenPageViews` and `totalUsers` on the five page paths, any entry point. | GA4 `pagePath` | Phase 3 |
| **Sign-ups per skill** | New `ai101_waitlist` rows with `source` in the five slugs and `created_at` in the range. First sign-up per person per skill. | Our database | Phase 1 |
| **Sign-ups by source tag** | The same rows split by `src` (`ig`, none, other), and by `utm_*` once captured. | Our database | Phase 1 (`src`), Phase 2 (`utm_*`) |
| **Opened the setup** (four skills) | Of those sign-ups, how many have a free account that opened that skill's guided setup at least once. Not defined for Sounds Like You. | `skill_opens_daily` joined to `users` by email | Phase 1 |
| **Visit to sign-up rate** | Sign-ups ÷ visits, per skill and in total, for the same range. Per campaign only once `utm_*` is stored (Phase 2), because until then GA4's campaign and our `src` are not the same field. An aggregate ratio, never per person: GA4 and our rows share no key. | GA4 + our database | Phase 3 |
| **Sign-up to paid rate** | Of the people who signed up in the range, how many paid for anything afterward: a plan order (`orders.status` paid, not a comp) or a single skill (`skill_purchases`, not refunded), with the payment time after the sign-up time. Also shown as a count and, optionally, the dollars. | Our database | Phase 1 |
| **Trend** | Visits and sign-ups per day across the range, by program-zone day (America/Chicago, `fmt.*` for every label). | GA4 + our database | Phase 1 (sign-ups), Phase 3 (visits) |
| **Date range** | Presets only: Last 7 Days, Last 30 Days, Last 90 Days, Since Launch. A custom date picker is net-new UI the admin kit does not have; propose it separately if Spring needs it. | n/a | Phase 1 |

Sketches of the read-only queries (Phase 1; written in drizzle when built, every instant epoch ms):

```sql
-- Sign-ups per skill, per program-zone day, per src tag
select source,
       to_char(to_timestamp(created_at / 1000.0) at time zone 'America/Chicago', 'YYYY-MM-DD') as day,
       coalesce(src, '') as src,
       count(*) as signups
from ai101_waitlist
where source = any($1)              -- the five slugs
  and created_at >= $2 and created_at < $3
group by 1, 2, 3;

-- Opened the guided setup (the four skills; skill ids equal their slugs, to confirm with skillIdOfPage)
select w.source, count(distinct w.email) as opened
from ai101_waitlist w
join users u on lower(u.email) = w.email and u.is_test = false
join skill_opens_daily o on o.user_id = u.id and o.skill_id = w.source
where w.source = any($1) and w.created_at >= $2 and w.created_at < $3
group by 1;

-- Sign-up to paid: anything paid after the sign-up
select w.source, count(distinct w.email) as paid
from ai101_waitlist w
where w.source = any($1) and w.created_at >= $2 and w.created_at < $3
  and (exists (select 1 from orders o
               where lower(o.email) = w.email and o.origin <> 'comp'
                 and o.status = 'paid' and o.paid_at >= w.created_at)
    or exists (select 1 from skill_purchases p left join users u on u.id = p.user_id
               where lower(coalesce(p.email, u.email)) = w.email
                 and p.refunded_at is null and p.purchased_at >= w.created_at))
group by 1;
```

Notes on reading the numbers:
- **GA4 undercounts.** Ad blockers, the Instagram in-app browser and people who leave before the tag loads are not counted, so our sign-ups can be high against GA4's visits. A rate over 100% is shown as it is, with a note, never capped.
- **Recent sign-ups have had less time to buy.** The paid rate is a cohort rate: sign-ups in the range, purchases any time after. The panel says so under the tile.
- **First touch only.** A person who signs up for the same skill twice keeps their first row, first `src` and first time.

---

## 2. Data sources and how to pull each one

### 2.1 Google Analytics 4: the Data API, with a service account (Phase 3)

- **API:** Google Analytics Data API v1beta, `properties/{id}:runReport`, from the API server only. Nothing changes in the browser, so the CSP is untouched.
- **Client:** the official Node client (`@google-analytics/data`) or `google-auth-library` plus `fetch`. Either is a new API dependency, listed in the phase's DECISIONS entry.
- **Two reports per refresh:**
  1. Landing sessions: dimensions `date`, `landingPage`, `sessionSource`, `sessionMedium`, `sessionCampaignName`, `sessionManualAdContent`; metrics `sessions`, `totalUsers`, `engagedSessions`; filter `landingPage` in the five paths and `hostName` = `www.amplifiedimpact.io`.
  2. Page views: dimensions `date`, `pagePath`; metrics `screenPageViews`, `totalUsers`; the same filters on `pagePath`.
- **Cache, do not call on every page load.** A job on the existing scheduler (`apps/api/src/jobs/`) refreshes today and yesterday hourly and the last 90 days nightly into a small table (proposed `ga4_daily`: day, path, source, medium, campaign, content, sessions, views, users, fetched_at). The panel reads only that table. This keeps the panel fast, keeps it working through a Google outage, and stays far inside GA4's quotas (a standard property allows tens of thousands of tokens an hour; this uses a handful).
- **Freshness:** GA4 finishes processing a day within about a day. The panel stamps "Google Analytics updated" with the last fetch time and marks today as partial.
- **Thresholds:** if Google signals is on, GA4 may withhold very small rows. Worth checking in the property (open question 7).
- **Time zone:** GA4 reports days in the property's time zone. Our days are America/Chicago. If they differ, the trend's two lines are a few hours apart at each day's edge (open question 7).

**Credentials Connor adds himself** (in Railway, never in the repo; I have not read or printed any secret):

| Variable (proposed name) | What it is | Secret? |
|---|---|---|
| `GA4_PROPERTY_ID` | The numeric property id (GA4 Admin › Property details). Not the `G-` measurement id. | No, but kept in Railway |
| `GA4_SERVICE_ACCOUNT_KEY` | The service account's JSON key. | **Yes** |

Steps for Connor:
1. In Google Cloud, in a project he controls, enable the **Google Analytics Data API**.
2. Create a service account with no project roles, and create a JSON key for it.
3. In GA4, Admin › Property access management, add the service account's email with the **Viewer** role. Read only.
4. Paste both values into Railway on the API service. Both go in `.railway/railway.ts` as `preserve()`, like `GHL_TOKEN`, so a `railway config apply` can never overwrite them.

If the Google Cloud organization blocks key creation, the fallback is an OAuth refresh token for Connor's own Google user with the `analytics.readonly` scope, stored the same way. The Console's environment page shows each variable only as present or not configured (D-168's rule), never its value.

### 2.2 Our own Postgres (Phase 1)

Read-only queries over `ai101_waitlist`, `users`, `skill_opens_daily`, `orders` and `skill_purchases` (section 1). No new table for Phase 1. Phase 2 adds columns (section 4). The panel shows counts and rates only: no names, addresses or phone numbers.

### 2.3 ManyChat (not in v1)

The app has no ManyChat integration. ManyChat reports each button's clicks in its own flow analytics. Its public API (a page token from ManyChat's Settings › API) is built for subscribers, tags, custom fields and sending; I could not confirm that it exposes per-button click counts, so v1 does not depend on it. If Spring wants exact click counts in the panel, the reliable option is a first-party click counter (Phase 4).

### 2.4 GoHighLevel (read only, only if needed)

Not needed for v1: our database is the system of record for every sign-up made on our pages, and GHL is a copy. GHL matters only if ManyChat writes leads into a GHL location **directly**, from the DM, without the person submitting our page's form (open question 1). Those leads would never reach our database. If so:
- Read only: contacts by tag, through a **separate read-only private integration token** (contacts read scope), never the sync's `GHL_TOKEN`, so the dashboard can never write.
- For Amplified Impact's sub-account (`zOlf5CRngJoWhUnZRHvn`): Connor creates the token.
- For Spring's own location: only with Spring's permission; it holds hundreds of non-Amplified tags and contacts.
- Never start, edit or publish a workflow, as every GHL rule in DECISIONS.md already says.

---

## 3. The UTM convention for every ManyChat link

Every ManyChat link to a free skill carries **both** our own `src` tag and the standard UTMs:
- `src` feeds our database and GHL today, with no code change.
- The `utm_*` tags feed GA4 today. From Phase 2 they are also stored on the sign-up.

### Rules

1. **Lowercase only, hyphens between words, no spaces.** GA4 treats `Instagram` and `instagram` as two sources.
2. **Link straight to the skill's page**, not to `/library`. If a visitor lands on the Library and clicks through, GA4 keeps the session's UTMs but our `src` is lost.
3. **Never put UTMs on links inside our own site.** They start a new session and overwrite the real source.
4. **No link shortener that drops the query string.** ManyChat's own URL buttons keep it.
5. `src` must be 1 to 32 letters, digits, hyphens or underscores, or it is not recorded.

### The fields

| Parameter | Value | Meaning |
|---|---|---|
| `src` | `ig` (Instagram). For any other platform use its short name (`fb`, `tt`); GHL tags those `src-other` until a tag is added (Phase 2). | Our first-party tag. `ig` already becomes GHL's `src-ig`. |
| `utm_source` | `instagram`, `facebook`, `tiktok` | The platform the DM was sent on. |
| `utm_medium` | `dm` for a ManyChat DM. (`bio` for the link in bio, `story` for a story link, if Spring tags those too.) | How it was delivered. With a social `utm_source`, GA4 still files `dm` under Organic Social. |
| `utm_campaign` | `free-<slug>` | The lead magnet. Matches our `source` column word for word. |
| `utm_content` | The ManyChat trigger keyword, lowercase, e.g. `brain` | Which automation or post sent the click. Optional but recommended. |

### Copy-ready links (Instagram DM)

The keyword in `utm_content` is an **example**: replace it with the keyword the ManyChat flow actually listens for.

| Skill | Link |
|---|---|
| AI Brain Setup | `https://www.amplifiedimpact.io/ai-brain-setup?src=ig&utm_source=instagram&utm_medium=dm&utm_campaign=free-ai-brain-setup&utm_content=brain` |
| Sounds Like You | `https://www.amplifiedimpact.io/voice-profile?src=ig&utm_source=instagram&utm_medium=dm&utm_campaign=free-voice-profile&utm_content=voice` |
| AI Brain Tune-Up | `https://www.amplifiedimpact.io/ai-brain-tuneup?src=ig&utm_source=instagram&utm_medium=dm&utm_campaign=free-ai-brain-tuneup&utm_content=tuneup` |
| Perfect Week | `https://www.amplifiedimpact.io/perfect-week?src=ig&utm_source=instagram&utm_medium=dm&utm_campaign=free-perfect-week&utm_content=week` |
| Inbox and Meeting Follow-Through | `https://www.amplifiedimpact.io/inbox-meeting-follow-through?src=ig&utm_source=instagram&utm_medium=dm&utm_campaign=free-inbox-meeting-follow-through&utm_content=inbox` |

For a Facebook Messenger flow, swap `src=ig` for `src=fb` and `utm_source=instagram` for `utm_source=facebook`; the rest stays.

**This step needs no code and can start today.** GA4 starts collecting campaign data from the first tagged click, so the panel has history to show when it ships.

---

## 4. Are downloads first-party captured today, and what is missing

**Partly.** Every sign-up on our pages is in our own Postgres, with its skill and time. For the four skills, every opened guided setup is too. What is missing:

| # | Gap | Effect on the panel | Fix (phase) |
|---|---|---|---|
| 1 | No `utm_*` stored on a sign-up, only `src` (one short tag). | Sign-ups cannot be split by campaign or keyword, and visit to sign-up cannot be computed per campaign. | Store `utm_source`, `utm_medium`, `utm_campaign`, `utm_content` (each a short, validated slug, nullable) on `ai101_waitlist`; the two page scripts post them, as they post `src` (Phase 2, one migration). |
| 2 | The no-JS form posts no `src`. | A no-JS sign-up shows as untagged. | Hidden `src` and `utm_*` inputs, filled by the server from the request's query when it serves the page, or by the script (Phase 2). |
| 3 | `src` and UTMs are read only from the landing URL. | A visitor who moves to another page before signing up loses them. | Keep them in `sessionStorage` on www for the visit (Phase 2). |
| 4 | GA4 gets no event when someone signs up. | GA4 cannot report sign-ups or build its own funnel. | A GA4 `generate_lead` and Meta `Lead`, with the skill's slug only and no personal data, after a successful opt-in. Amends D-155 (Phase 2). |
| 5 | No first-party count of page visits or link clicks. | Visits depend on GA4. | GA4 Data API (Phase 3). Optionally a click counter (Phase 4). |
| 6 | Sounds Like You records nothing after the sign-up. | No "opened" figure for it. | Accept it, or record the gated steps' first view later. Not proposed now. |
| 7 | Sign-up rows have no test flag. | Staff test sign-ups count as leads. | Exclude by a staff and test address list in the query, or show a Show Test Accounts switch as Cohort › Insights does (open question 8). |
| 8 | Leads ManyChat may capture in the DM never reach our database. | They are invisible to the panel. | Depends on open question 1; GHL read (section 2.4). |
| 9 | `src` values other than `ig` and `qr` become GHL `src-other`. | `fb` and `tt` are not told apart in GHL. | Add their tags to `SRC_TAGS` (Phase 2). |

---

## 5. Proposed route, layout and components

> **PROPOSED, not approved.** Connor must approve the new route and the new API path. This is a net-new admin screen with no reference file, so, like the Console's screens (D-157), it is not golden-pinned. It must meet D-156's bar through `lms-mobile.spec.ts` (no sideways scroll at 320 to 1280, nothing under 16px, 44px targets, 48px primaries) and have zero serious or critical axe violations.

### Where it lives

- **Recommended:** a new tab **Lead Magnets** in Revenue, after Usage: `/admin/revenue/lead-magnets`. Revenue already holds the two other read-only insights tabs (Summary and Usage), and the funnel ends in a purchase. One line in `AREAS.revenue.tabs` (`apps/web/src/shell/admin/adminNav.ts`) and one child route in `router.tsx`; no new sidebar row.
- **Alternative:** a new top-level **Marketing** page (`/admin/marketing`, first tab Lead Magnets). It gives room for ads and email later, but adds a sidebar row, a palette entry and an area head.
- **API (proposed):** `GET /api/console/lead-magnets?days=30&skill=&source=`, registered with the Console's other read routes (`apps/api/src/console/routes.ts`), read-only, rate limited like Usage's.
- **Who can open it (proposed):** a new Console capability `leads.read`, granted to Owner, Admin and Support. The panel shows only counts and rates, so it is safe for Support. Spring needs a staff sign-in with one of those roles (open question 3).

### Layout, top to bottom

All from the R2 kit (`apps/web/src/components/r2/`) and the Usage page's patterns. Tokens only, icons only through `<Icon>` from `ICONS`, every time through `fmt.*`. Labels are Title Case and descriptions sentence case. The words below are drafts for approval, not final copy.

1. **Area head and filters.** The Revenue area's `PageHead` with the tab's own description, e.g. "How the five free skills turn social traffic into sign-ups and buyers." Then a filter row of `Sel`s: Range (Last 7 Days, Last 30 Days, Last 90 Days, Since Launch), Skill (All Free Skills, then each of the five) and Source (All Sources, then each `utm_source` or `src` seen). Under it, a `Stamp`: "Google Analytics updated <time>".
2. **Tiles** (`Stat`, six, as Usage has six): Visits, Free-Skill Page Views, Sign-Ups, Visit to Sign-Up, Sign-Up to Paid, Paid. Each `sub` names its source and, for the paid rate, that it is a cohort rate. A tile without its source reads "Unavailable": GA4's tiles until Phase 3, or whenever the credentials are not set.
3. **Trend** (`Card`, title "Visits and Sign-Ups per Day"): two stacked single-series bar charts in Usage's CSS pattern, one for visits and one for sign-ups, each `role="img"` with a sentence `aria-label` (e.g. "Sign-ups per day, Nov 6 to Dec 5: 84 in all, 11 on the busiest day."). No chart library and no colour-only legend.
4. **By Skill** (`Table`, five rows and a total): Skill, Page Views, Visits, Sign-Ups, Visit to Sign-Up, Opened Setup, Paid, Sign-Up to Paid. "Opened Setup" reads "Not tracked" for Sounds Like You. Rates may carry the kit's `Bar`.
5. **By Source** (`Table`): Source, Medium, Campaign, Content, Visits, Sign-Ups, Visit to Sign-Up. Until Phase 2, sign-ups are matched by `src` only, and the table says so in a note under it. Untagged traffic is its own row, "Direct or Untagged".
6. **States:** `Skel` while loading, `ErrorState` with Retry on a failed load, `Empty` before the first sign-up or before GA4 is connected, and the Console's `Denied` for a role without `leads.read`.
7. **Fixture mode:** a fixture record (`apps/web/src/data/console-fixture-*.ts`) so `preview:fixture`, e2e and the phone checks run without the API. No demo control or query parameter in http mode.

### Where the code would go (for the estimate)

- `packages/core/src/lead-magnets.ts` with unit tests: the five slugs as one list (the core, web and API copies held equal by a test), the ranges, the rate rules, the per-day buckets in the program zone and the view-model. Business logic stays in core, as CLAUDE.md requires.
- `apps/api/src/console/lead-magnets.ts`: the route and the read queries; `apps/api/src/integrations/ga4.ts` and a job for the GA4 cache (Phase 3).
- `apps/web/src/routes/admin/revenue/LeadMagnets.tsx`, `leadMagnets.vm.ts` and a CSS module; `adminNav.ts`, `router.tsx` and the breadcrumbs; `apps/web/src/data/console.ts` (one call) and its fixture.
- `compliance/tests/e2e/`: the phone checks and an axe pass for the new tab.

---

## 6. Effort, phases and open questions

### Phases

| Phase | What ships | Needs | Effort |
|---|---|---|---|
| **0. Tag the links** (no code) | Spring puts section 3's links on every ManyChat flow. GA4 and our `src` start collecting at once. | Spring, 30 to 60 minutes | none for the build |
| **1. The panel on our own data** | The Lead Magnets tab with Sign-Ups, Opened Setup, Paid and Sign-Up to Paid, the sign-ups trend, By Skill, and By Source by `src`. GA4 tiles read "Unavailable". | Route approval and a DECISIONS entry. No credentials, no migration. | 2 to 3 days with tests |
| **2. First-party UTM capture** | `utm_*` columns on `ai101_waitlist` (one migration), both page scripts and the no-JS form post them, `src` and UTMs kept for the visit, `fb` and `tt` tags in GHL, GA4 `generate_lead` and Meta `Lead`. | DECISIONS entries (amends D-155 and the opt-in's privacy wording if needed); migration review. | 1.5 to 2 days |
| **3. GA4 in the panel** | GA4 client, cache table and job, Visits, Page Views, visit to sign-up rates, the visits trend, By Source with GA4 sessions, a GA4 row on the Integrations and environment pages. | Connor's two variables (section 2.1), a DECISIONS entry, `railway config plan` reviewed. | 2 to 3 days |
| **4. Optional** | A first-party click counter (a short redirect such as `/go/<slug>` that counts and forwards, with no personal data); GHL or ManyChat reads if open question 1 needs them; the L10 weekly scorecard line from Spring's plan. | Each its own approval. | 1 to 2 days each |

Phases 1 to 3 come to about **6 to 8 working days**, each behind its own pull request and green gate, never merged without Connor.

### Open questions

1. **Where do ManyChat's leads go?** Does ManyChat only send the link (so the person signs up on our page and our sync tags them in GHL), or does it also collect the email in the DM and push the contact into a GHL location? If it pushes, is that **Amplified Impact's sub-account (`zOlf5CRngJoWhUnZRHvn`) or Spring's own location**? Leads pushed straight into GHL never reach our database or this panel.
2. **Has `GHL_LOCATION_ID` moved yet?** D-134 records the sync as writing to Spring's location until Connor swaps the variable to `zOlf5CRngJoWhUnZRHvn` (D-135). This plan did not read the variable.
3. **Route and access.** Revenue › Lead Magnets or a new Marketing page? A new `leads.read` capability for Owner, Admin and Support? Does Spring have a staff sign-in, and with which role?
4. **What counts as paid**, and in what window? Plan orders only, or single $37 skills too (proposed: both)? Does a trial count? Any purchase after the sign-up, or within 30, 60 or 90 days?
5. **Platforms.** Instagram only, or Facebook, TikTok or WhatsApp flows too? This fixes the `utm_source` and `src` lists.
6. **Do the DMs link to each skill's page**, or to `/library?show=free` ("Get 5 Free Skills")? The plan assumes the skill page.
7. **GA4 property.** Who administers it, can Connor add a Viewer service account, what is its reporting time zone, and is Google signals on?
8. **Test and staff sign-ups.** Exclude by a list of staff and test addresses, or show a Show Test Accounts switch?
9. **"Download" wording.** Is a sign-up the download Spring means, or the opened guided setup? The plan shows both.
10. **The five.** Confirm they are D-115's free five, with Sounds Like You (a guide) counted as one of them.
11. **History.** GA4 has data since its install (D-155, mid-November 2026, if that pull request is live in production). Sign-ups go back to D-038. UTMs on sign-ups start only from Phase 2. Is that enough history for Spring?
12. **Custom dates.** Are the four presets enough, or does Spring need a custom date range? That is a new control the admin kit does not have.

---

## What this plan did not do

- No code, migration, route, variable or Railway change.
- No database query, read or write, against any environment.
- No call to GA4, GHL, ManyChat or Stripe, and no secret read or printed.
- Nothing merged.
