// Revenue › Lead Magnets (D-290): the five free skills' visits, opt-ins, opens and purchases. Registered by
// `registerConsoleRoutes` inside its scope, so its `private, no-store` hook covers every answer here.
//
//   GET /api/console/lead-magnets?days=7|30|90   → `LeadMagnetsReport` (`@ai/core/lead-magnets`), the last 30 days in the
//                                                  program zone (CT) when `days` is absent. `usage.read`: every Console
//                                                  role (Owner, Admin, Support), as Revenue › Usage beside it; nobody else.
//
// WHAT IT COUNTS, all of it first-party and none of it from GoHighLevel or ManyChat:
//   visits     `lead_visits` (routes/lead-magnets.ts), one per page view, a reload within 30 minutes not counted again.
//   opt-ins    `ai101_waitlist` rows whose `source` is one of the five pages, first touch on the row.
//   opened     the person's learner account opened that skill's guided setup (`skill_opens_daily`); Sounds Like You
//              opens on its own page, so core counts each of its opt-ins as opened.
//   purchases  a paid plan order (not a comp) or a $37 skill (not refunded) after the opt-in, by the same address.
//
// TEST ACCOUNTS. Every query leaves out `users.is_test`: an opt-in by a test account's address, a visit from a browser
// linked to a test account or used by a test account's opt-in, and so every open and purchase that follows them. How
// many were left out is reported under Tracking Health. Counts only: no name, email or number leaves the server.
//
// READ-ONLY. Nothing here writes, `audit_log` included (a refusal's row is the guard's, as on every Console route).

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { programDay } from '@ai/core/console-usage';
import { LEAD_MAGNET_PAGES } from '@ai/core/lead-attribution';
import { leadMagnetsReport, parseLeadMagnetsQuery } from '@ai/core/lead-magnets';
import type { LeadHealthRows, LeadMagnetRange, LeadSignupRow, LeadVisitCounts } from '@ai/core/lead-magnets';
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

async function visitCounts(db: Database, r: LeadMagnetRange): Promise<LeadVisitCounts> {
  const inRange = sql`v.at >= ${r.fromMs} and v.at < ${r.toMs} and v.page in (${pages}) and not ${testVisitor(sql`v.visitor_id`)}`;
  const [byDayPage, byPage, [all], bySource] = await Promise.all([
    rowsOf(db, sql`select v.day, v.page, count(*)::int as visits from lead_visits v where ${inRange} group by v.day, v.page`),
    rowsOf(db, sql`select v.page, count(distinct v.visitor_id)::int as visitors from lead_visits v where ${inRange} group by v.page`),
    rowsOf(db, sql`select count(distinct v.visitor_id)::int as visitors, count(*) filter (where ${anyTag})::int as tagged from lead_visits v where ${inRange}`),
    rowsOf(
      db,
      sql`select v.utm_source, v.utm_medium, v.utm_campaign, v.utm_content, count(*)::int as visits, count(distinct v.visitor_id)::int as visitors
            from lead_visits v where ${inRange}
           group by v.utm_source, v.utm_medium, v.utm_campaign, v.utm_content`,
    ),
  ]);
  return {
    byDayPage: byDayPage.map((x) => ({ day: String(x.day), page: String(x.page), visits: n(x.visits) })),
    visitorsByPage: byPage.map((x) => ({ page: String(x.page), visitors: n(x.visitors) })),
    visitors: n(all?.visitors),
    tagged: n(all?.tagged),
    bySource: bySource.map((x) => ({ utmSource: s(x.utm_source), utmMedium: s(x.utm_medium), utmCampaign: s(x.utm_campaign), utmContent: s(x.utm_content), visits: n(x.visits), visitors: n(x.visitors) })),
  };
}

async function signupRows(db: Database, r: LeadMagnetRange): Promise<LeadSignupRow[]> {
  const rows = await rowsOf(
    db,
    sql`select w.email, w.source, w.created_at, w.utm_source, w.utm_medium, w.utm_campaign, w.utm_content,
               (w.visitor_id is not null and exists (select 1 from lead_visitors lv where lv.id = w.visitor_id)) as linked,
               exists (select 1 from users u join skill_opens_daily o on o.user_id = u.id
                        where lower(u.email) = w.email and o.skill_id = ${openedSkill}) as opened,
               (exists (select 1 from orders o
                         where lower(o.email) = w.email and o.status = 'paid' and o.origin <> 'comp' and o.paid_at >= w.created_at)
                or exists (select 1 from skill_purchases p left join users pu on pu.id = p.user_id
                            where lower(coalesce(p.email, pu.email)) = w.email and p.refunded_at is null and p.purchased_at >= w.created_at)) as purchased
          from ai101_waitlist w
         where w.source in (${pages}) and w.created_at >= ${r.fromMs} and w.created_at < ${r.toMs}
           and not ${testEmail(sql`w.email`)}`,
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

/** The report for a range. Read-only. */
export async function leadMagnetsReportFor(db: Database, range: LeadMagnetRange, now: number) {
  const [visits, signups, health] = await Promise.all([visitCounts(db, range), signupRows(db, range), healthRows(db, range)]);
  return leadMagnetsReport(range, visits, signups, health, now);
}

const queryOf = (req: FastifyRequest): Record<string, unknown> => (req.query ?? {}) as Record<string, unknown>;

export function registerLeadMagnetReportRoutes(scope: FastifyInstance): void {
  scope.get(
    LEAD_MAGNET_REPORT_PATHS.leadMagnets,
    { preHandler: [requireSession, requireConsole('usage.read')], config: limit(CONSOLE_RATE.read) },
    async (req, reply): Promise<FastifyReply> => {
      const now = clock.now();
      const parsed = parseLeadMagnetsQuery(queryOf(req), now);
      if (!parsed.ok) return consoleError(reply, 'invalid_query', 'That range isn’t valid.');
      return reply.send(await leadMagnetsReportFor(getDb(), parsed.value, now));
    },
  );
}
