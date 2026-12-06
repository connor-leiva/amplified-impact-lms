// Revenue › Lead Magnets (D-291): the five free skills' visits, opt-ins, opens and purchases. Registered by
// `registerConsoleRoutes` inside its scope, so its `private, no-store` hook covers every answer here.
//
//   GET /api/console/lead-magnets?days=7|30|90&source=   → `LeadMagnetsReport` (`@ai/core/lead-magnets`), the last 30
//        days in the program zone (CT) when `days` is absent, every source when `source` is. `source` is one
//        `utm_source` as stored, or `(direct)` for none: visits by their own tag, opt-ins by their first touch. The
//        filter's choices are counted over every source. `usage.read`: every Console role (Owner, Admin, Support), as
//        Revenue › Usage beside it; nobody else.
//
// WHAT IT COUNTS, all of it first-party and none of it from GoHighLevel or ManyChat:
//   visits     `lead_visits` (routes/lead-magnets.ts), one per page view, a reload within 30 minutes not counted again.
//   opt-ins    `ai101_waitlist` rows whose `source` is one of the five pages, first touch on the row.
//   opened     the person's learner account opened that skill's guided setup (`skill_opens_daily`); Sounds Like You
//              opens on its own page, so core counts each of its opt-ins as opened.
//   purchases  a paid plan order (not a comp) or a $37 skill (not refunded) after the opt-in, by the same address.
//   revenue    what those came to: each such order's checkout total (a two-pay's times the payments made, as Revenue
//              counts it) and each skill's price. Core counts each person once, from their earliest opt-in.
//   links      visits per page and utm_source, utm_medium and utm_campaign (and, with none of the three, per `?src=` and
//              referring host), so Tracking Health can name each link that is missing a tag.
//
// TEST ACCOUNTS. Every query leaves out `users.is_test`: an opt-in by a test account's address, a visit from a browser
// linked to a test account or used by a test account's opt-in, and so every open and purchase that follows them. How
// many were left out is reported under Tracking Health. Counts only: no name, email or number leaves the server.
//
// SAMPLE DATA. `report.sample` is true while the database holds any seed row: a visit, or an opt-in from the five pages,
// whose browser id starts `seed-` (`SEED_VISITOR_PREFIX`), which only `db:seed:lead-magnets` writes, since the beacon
// and the opt-ins take a browser id only as 32 hex characters. The whole database, not the range: the range's figures,
// the source choices and the last-visit line can each come from a seed row, so the page says Sample Data whenever any of
// it may be made up, and never when every row is real.
//
// READ-ONLY. Nothing here writes, `audit_log` included (a refusal's row is the guard's, as on every Console route).

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { programDay } from '@ai/core/console-usage';
import { LEAD_MAGNET_PAGES, SEED_VISITOR_PREFIX } from '@ai/core/lead-attribution';
import { DIRECT_SOURCE, leadMagnetsReport, parseLeadMagnetsQuery } from '@ai/core/lead-magnets';
import type { LeadHealthRows, LeadMagnetRange, LeadSignupRow, LeadSourceFilter, LeadVisitCounts } from '@ai/core/lead-magnets';
import { skillIdOfPage } from '@ai/core/skill-guides';
import { requireSession } from '../auth';
import type { Database } from '../db/client';
import { getDb } from '../db/client';
import { clock } from '../lib/clock';
import { consoleError, requireConsole } from './guard';
import { CONSOLE_RATE, limit } from './routes';

export const LEAD_MAGNET_REPORT_PATHS = {
  leadMagnets: '/api/console/lead-magnets',
} as const;

const pages = sql.join(LEAD_MAGNET_PAGES.map((p) => sql`${p}`), sql`, `);

/** True when a browser belongs to a test account: linked to one, or used by one's opt-in. */
const testVisitor = (visitorId: SQL): SQL => sql`(
  exists (select 1 from lead_visitors tv join users tu on tu.id = tv.user_id where tv.id = ${visitorId} and tu.is_test)
  or exists (select 1 from ai101_waitlist tw join users tu on lower(tu.email) = tw.email where tw.visitor_id = ${visitorId} and tu.is_test))`;

/** True when an address is a test account's. */
const testEmail = (email: SQL): SQL => sql`exists (select 1 from users tu where lower(tu.email) = ${email} and tu.is_test)`;

const anyTag = sql`(v.utm_source is not null or v.utm_medium is not null or v.utm_campaign is not null or v.utm_content is not null)`;

/** A link with none of source, medium and campaign: told apart by its `?src=` and referring host instead. */
const noLinkTags = sql`(v.utm_source is null and v.utm_medium is null and v.utm_campaign is null)`;

/** The source filter on a row's `utm_source` (`alias.utm_source`): none for every source, null for `(direct)`. */
const sourceIs = (column: SQL, source: LeadSourceFilter): SQL =>
  source === null ? sql`true` : source === DIRECT_SOURCE ? sql`${column} is null` : sql`${column} = ${source}`;

/** What a person paid after an opt-in, in cents: the plan orders and skills that make `purchased` true. */
const revenueAfter = sql`(
  coalesce((select sum(coalesce(o.amount_total, 0) * (case when o.option = 'two_pay' then greatest(1, o.payments_made) else 1 end))
              from orders o
             where lower(o.email) = w.email and o.status = 'paid' and o.origin <> 'comp' and o.paid_at >= w.created_at), 0)
  + coalesce((select sum(coalesce(p.amount, 0)) from skill_purchases p left join users pu on pu.id = p.user_id
               where lower(coalesce(p.email, pu.email)) = w.email and p.refunded_at is null and p.purchased_at >= w.created_at), 0)
)`;

/** The skill id `skill_opens_daily` records for each page's guided setup; none for a page that opens on its own. */
const openedSkill = sql`case w.source ${sql.join(
  LEAD_MAGNET_PAGES.flatMap((p) => {
    const id = skillIdOfPage(p);
    return id === null ? [] : [sql`when ${p} then ${id}`];
  }),
  sql` `,
)} end`;

type Row = Record<string, unknown>;
const rowsOf = async (db: Database, q: SQL): Promise<Row[]> => [...((await db.execute(q)) as unknown as Row[])];
const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const nOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const s = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** Visits in the range, on the five pages, not a test account's, under the source filter. */
const visitsIn = (r: LeadMagnetRange, source: LeadSourceFilter): SQL =>
  sql`v.at >= ${r.fromMs} and v.at < ${r.toMs} and v.page in (${pages}) and not ${testVisitor(sql`v.visitor_id`)} and ${sourceIs(sql`v.utm_source`, source)}`;

/** Opt-ins in the range, from the five pages, not a test account's, under the source filter (by first touch). */
const signupsIn = (r: LeadMagnetRange, source: LeadSourceFilter): SQL =>
  sql`w.source in (${pages}) and w.created_at >= ${r.fromMs} and w.created_at < ${r.toMs} and not ${testEmail(sql`w.email`)} and ${sourceIs(sql`w.utm_source`, source)}`;

async function visitCounts(db: Database, r: LeadMagnetRange, source: LeadSourceFilter): Promise<LeadVisitCounts> {
  const inRange = visitsIn(r, source);
  const [byDayPage, byPage, [all], bySource, byLink] = await Promise.all([
    rowsOf(db, sql`select v.day, v.page, count(*)::int as visits from lead_visits v where ${inRange} group by v.day, v.page`),
    rowsOf(db, sql`select v.page, count(distinct v.visitor_id)::int as visitors from lead_visits v where ${inRange} group by v.page`),
    rowsOf(db, sql`select count(distinct v.visitor_id)::int as visitors, count(*) filter (where ${anyTag})::int as tagged from lead_visits v where ${inRange}`),
    rowsOf(
      db,
      sql`select v.utm_source, v.utm_medium, v.utm_campaign, v.utm_content, count(*)::int as visits, count(distinct v.visitor_id)::int as visitors
            from lead_visits v where ${inRange}
           group by v.utm_source, v.utm_medium, v.utm_campaign, v.utm_content`,
    ),
    rowsOf(
      db,
      sql`select v.page, v.utm_source, v.utm_medium, v.utm_campaign,
                 case when ${noLinkTags} then v.referrer end as referrer,
                 case when ${noLinkTags} then v.src end as src,
                 count(*)::int as visits
            from lead_visits v where ${inRange}
           group by 1, 2, 3, 4, 5, 6`,
    ),
  ]);
  return {
    byDayPage: byDayPage.map((x) => ({ day: String(x.day), page: String(x.page), visits: n(x.visits) })),
    visitorsByPage: byPage.map((x) => ({ page: String(x.page), visitors: n(x.visitors) })),
    visitors: n(all?.visitors),
    tagged: n(all?.tagged),
    bySource: bySource.map((x) => ({ utmSource: s(x.utm_source), utmMedium: s(x.utm_medium), utmCampaign: s(x.utm_campaign), utmContent: s(x.utm_content), visits: n(x.visits), visitors: n(x.visitors) })),
    byLink: byLink.map((x) => ({
      page: String(x.page),
      utmSource: s(x.utm_source),
      utmMedium: s(x.utm_medium),
      utmCampaign: s(x.utm_campaign),
      referrer: s(x.referrer),
      src: s(x.src),
      visits: n(x.visits),
    })),
  };
}

/** The All Sources filter's choices: every `utm_source` in the range over every source, busiest first. */
async function sourceOptions(db: Database, r: LeadMagnetRange): Promise<string[]> {
  const rows = await rowsOf(
    db,
    sql`select utm_source, sum(n)::int as n from (
          select v.utm_source, count(*) as n from lead_visits v where ${visitsIn(r, null)} group by v.utm_source
          union all
          select w.utm_source, count(*) as n from ai101_waitlist w where ${signupsIn(r, null)} group by w.utm_source
        ) t group by utm_source order by n desc, utm_source nulls last limit 100`,
  );
  return rows.map((x) => s(x.utm_source) ?? DIRECT_SOURCE);
}

async function signupRows(db: Database, r: LeadMagnetRange, source: LeadSourceFilter): Promise<LeadSignupRow[]> {
  const rows = await rowsOf(
    db,
    sql`select w.email, w.source, w.created_at, w.utm_source, w.utm_medium, w.utm_campaign, w.utm_content,
               (w.visitor_id is not null and exists (select 1 from lead_visitors lv where lv.id = w.visitor_id)) as linked,
               exists (select 1 from users u join skill_opens_daily o on o.user_id = u.id
                        where lower(u.email) = w.email and o.skill_id = ${openedSkill}) as opened,
               (exists (select 1 from orders o
                         where lower(o.email) = w.email and o.status = 'paid' and o.origin <> 'comp' and o.paid_at >= w.created_at)
                or exists (select 1 from skill_purchases p left join users pu on pu.id = p.user_id
                            where lower(coalesce(p.email, pu.email)) = w.email and p.refunded_at is null and p.purchased_at >= w.created_at)) as purchased,
               ${revenueAfter}::bigint as revenue_cents
          from ai101_waitlist w
         where ${signupsIn(r, source)}`,
  );
  return rows.map((x) => ({
    person: String(x.email),
    page: String(x.source),
    day: programDay(n(x.created_at)),
    utmSource: s(x.utm_source),
    utmMedium: s(x.utm_medium),
    utmCampaign: s(x.utm_campaign),
    utmContent: s(x.utm_content),
    linked: x.linked === true,
    opened: x.opened === true,
    purchased: x.purchased === true,
    revenueCents: n(x.revenue_cents),
  }));
}

async function healthRows(db: Database, r: LeadMagnetRange): Promise<LeadHealthRows> {
  const [[visits], [signups]] = await Promise.all([
    rowsOf(
      db,
      sql`select min(v.at) as tracking_since,
                 max(v.at) filter (where not ${testVisitor(sql`v.visitor_id`)}) as last_visit_at,
                 count(*) filter (where v.at >= ${r.fromMs} and v.at < ${r.toMs} and v.page in (${pages}) and ${testVisitor(sql`v.visitor_id`)})::int as test_visits
            from lead_visits v`,
    ),
    rowsOf(
      db,
      sql`select max(w.created_at) filter (where not ${testEmail(sql`w.email`)}) as last_signup_at,
                 count(*) filter (where w.created_at >= ${r.fromMs} and w.created_at < ${r.toMs} and ${testEmail(sql`w.email`)})::int as test_signups
            from ai101_waitlist w
           where w.source in (${pages})`,
    ),
  ]);
  return {
    trackingSince: nOrNull(visits?.tracking_since),
    lastVisitAt: nOrNull(visits?.last_visit_at),
    lastSignupAt: nOrNull(signups?.last_signup_at),
    testVisits: n(visits?.test_visits),
    testSignups: n(signups?.test_signups),
  };
}

/** A browser id that starts `seed-`. LIKE's wildcards are not in the prefix, so this is a plain prefix match. */
const seedId = (visitorId: SQL): SQL => sql`${visitorId} like ${`${SEED_VISITOR_PREFIX}%`}`;

/** True while the database holds any seed row (see SAMPLE DATA above). */
export async function holdsSeedRows(db: Database): Promise<boolean> {
  const [row] = await rowsOf(
    db,
    sql`select exists (select 1 from lead_visits v where ${seedId(sql`v.visitor_id`)})
            or exists (select 1 from ai101_waitlist w where w.source in (${pages}) and ${seedId(sql`w.visitor_id`)}) as seeded`,
  );
  return row?.seeded === true;
}

/** The report for a range and source filter. Read-only. */
export async function leadMagnetsReportFor(db: Database, range: LeadMagnetRange, now: number, source: LeadSourceFilter = null) {
  const [visits, signups, health, options, sample] = await Promise.all([
    visitCounts(db, range, source),
    signupRows(db, range, source),
    healthRows(db, range),
    sourceOptions(db, range),
    holdsSeedRows(db),
  ]);
  return leadMagnetsReport(range, visits, signups, health, now, sample, { source, sourceOptions: options });
}

const queryOf = (req: FastifyRequest): Record<string, unknown> => (req.query ?? {}) as Record<string, unknown>;

export function registerLeadMagnetReportRoutes(scope: FastifyInstance): void {
  scope.get(
    LEAD_MAGNET_REPORT_PATHS.leadMagnets,
    { preHandler: [requireSession, requireConsole('usage.read')], config: limit(CONSOLE_RATE.read) },
    async (req, reply): Promise<FastifyReply> => {
      const now = clock.now();
      const parsed = parseLeadMagnetsQuery(queryOf(req), now);
      if (!parsed.ok) return consoleError(reply, 'invalid_query', parsed.field === 'days' ? 'That range isn’t valid.' : 'That source isn’t valid.');
      return reply.send(await leadMagnetsReportFor(getDb(), parsed.value, now, parsed.source));
    },
  );
}
