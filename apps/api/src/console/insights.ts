// Learner Insights (D-278, SPEC-learner-insights.md § 9.3): Cohort › Insights' reads. Registered by
// `registerConsoleRoutes` inside its scope, so its `private, no-store` hook covers every answer here.
//
//   GET /api/console/insights/:cohortId/summary   the tiles' dates: when tracking started, when lesson plays are counted from
//   GET /api/console/insights/:cohortId/usage     `?range=7d|30d|cohort` (default: cohort) → each learner's usage by day
//   GET /api/console/insights/:cohortId/clicks    D-280: each learner's clicks per event and target (first, last), and the
//                                                 steps each has opened (page views), for Never Clicked and Steps' Opened
//   GET /api/console/insights/:cohortId/videos    D-281: each learner's watching added up across visits (`video_watch`)
//   GET /api/console/insights/:cohortId/time      D-282: active time by learner, day, step and surface (`learner_time`)
//   GET /api/console/insights/user/:userId/timeline  D-283: one learner's timeline, 100 at a time (`?before=` the last
//                                                 page's `next`), from every source (`timelineRows`, `@ai/core`)
//
// WHO MAY READ. The pair `GET /api/console/users` reads (`users.read`), and the staff permission `viewLearners`, so the
// people who see Learners see Insights. No new Console capability and no new role. A staff member without `viewLearners`
// is refused as any Console refusal is (403 `console_forbidden`, one audit row).
//
// WHOSE ROWS. The cohort's learners by the one rule (`cohortRoster`, D-267) and the cohort's test learners (`users.is_test`),
// whom the screen leaves out unless Show Test Accounts is on. Nobody else's row leaves the server.
//
// READ-ONLY. Nothing here writes, `audit_log` included (a refusal's row is the guard's, as on every Console route). The
// answers are cached for 30 seconds per cohort and view (spec § 9.3).

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import { BUCKET_MS, addDays, programDay, programDayStart } from '@ai/core';
import { isInsightsRange, rangeDays } from '@ai/core/cohort-insights';
import { TIMELINE_PAGE, timelineRows } from '@ai/core/cohort-insights-timeline';
import type { InsightsTimeline, TimelineSources } from '@ai/core/cohort-insights-timeline';
import type { LearnerEventName, LearnerSurface } from '@ai/core';
import type { InsightsClicks, InsightsTime, InsightsVideos, InsightsRange, InsightsSummary, InsightsUsage, InsightsUsageRow } from '@ai/core/cohort-insights';
import { requireSession, viewerOrThrow } from '../auth';
import { getDb } from '../db/client';
import type { Database } from '../db/client';
import { cohorts, permissions, users } from '../db/schema';
import { clock } from '../lib/clock';
import { cohortRoster } from '../lib/cohort-roster';
import { audit } from './audit';
import { consoleError, requireConsole, staffActor } from './guard';
import { CONSOLE_RATE, limit } from './routes';

export const INSIGHTS_PATHS = {
  insightsSummary: '/api/console/insights/:cohortId/summary',
  insightsUsage: '/api/console/insights/:cohortId/usage',
  insightsClicks: '/api/console/insights/:cohortId/clicks',
  insightsVideos: '/api/console/insights/:cohortId/videos',
  insightsTime: '/api/console/insights/:cohortId/time',
  insightsTimeline: '/api/console/insights/user/:userId/timeline',
} as const;

const COHORT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const CACHE_MS = 30_000;
/** Whole Cohort reads at most this many days, as the Usage screen does (`USAGE_MAX_DAYS`). */
const MAX_DAYS = 400;

const cache = new Map<string, { at: number; value: unknown }>();
/** Tests start from nothing. */
export const resetInsightsCache = (): void => cache.clear();

async function cached<T>(key: string, now: number, read: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_MS && now >= hit.at) return hit.value as T;
  const value = await read();
  cache.set(key, { at: now, value });
  if (cache.size > 200) cache.delete(cache.keys().next().value as string);
  return value;
}

/** `viewLearners`, the staff permission Learners reads. The Owner always holds it (`can`). */
async function viewsLearners(db: Database, role: string | null): Promise<boolean> {
  if (role === 'Owner') return true;
  if (!role) return false;
  const [row] = await db
    .select({ allowed: permissions.allowed })
    .from(permissions)
    .where(and(eq(permissions.role, role), eq(permissions.perm, 'viewLearners')))
    .limit(1);
  return row?.allowed === true;
}

/** The rest of the guard: `viewLearners`, refused and audited as `requireConsole` refuses. */
async function requireViewLearners(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  const viewer = viewerOrThrow(req);
  const staff = staffActor(viewer);
  if (staff && (await viewsLearners(getDb(), staff.role))) return true;
  if (staff)
    await audit(req, {
      action: 'console.access_denied',
      outcome: 'denied',
      actor: staff,
      target: { type: 'route', id: `${req.method} ${req.routeOptions.url ?? req.url.split('?')[0]}` },
      after: { capability: 'viewLearners' },
    });
  consoleError(reply, 'console_forbidden');
  return false;
}

/** The cohort, or null for an id that names none. */
async function cohortOf(db: Database, cohortId: string): Promise<{ id: string; start: number } | null> {
  if (!COHORT_ID.test(cohortId)) return null;
  const [row] = await db.select({ id: cohorts.id, start: cohorts.start }).from(cohorts).where(eq(cohorts.id, cohortId)).limit(1);
  return row ? { id: row.id, start: Number(row.start) } : null;
}

/** The cohort's learners by the one rule, and its test learners. */
export async function insightsUserIds(db: Database, cohortId: string): Promise<string[]> {
  const roster = await cohortRoster(db);
  const tests = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.kind, 'learner'), eq(users.isTest, true), eq(users.cohortId, cohortId)));
  return [...new Set([...(roster[cohortId]?.learners ?? []), ...tests.map((u) => u.id)])].sort();
}

const idList = (ids: readonly string[]) => sql`(${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`;
const num = (v: unknown): number => Number(v ?? 0);

/** The first day `usage_daily` holds a lesson play, as an instant (its program day's start); null before any. */
async function lessonPlaysSince(db: Database): Promise<number | null> {
  const [row] = (await db.execute(sql`select min(day) as day from usage_daily where kind = 'lesson_play'`)) as unknown as { day: string | null }[];
  return row?.day ? programDayStart(row.day) : null;
}

/**
 * When tracking started: the first learner event or active-time row (D-279, migration 0053), whoever's it was. This is
 * the actual go-live, the day tracking first recorded data in production, never a fixed date (Connor, 2026-12-04); the
 * prune keeps both first rows, so it never moves forward with retention. Null before either table holds a row. Both minimums are index reads (`learner_events_user_at` has `at` second, so this is
 * a scan of a small table early on; `learner_time`'s primary key carries the bucket).
 */
export async function trackingStartedAt(db: Database): Promise<number | null> {
  const [row] = (await db.execute(sql`select least((select min(at) from learner_events), (select min(bucket) from learner_time)) as at`)) as unknown as { at: string | number | null }[];
  return row?.at == null ? null : Number(row.at);
}

export async function insightsSummary(db: Database, cohortId: string): Promise<InsightsSummary> {
  return { cohortId, trackingStartedAt: await trackingStartedAt(db), lessonPlaysSince: await lessonPlaysSince(db) };
}

/** Each of the cohort's learners' usage by program day, over the range. */
export async function insightsUsage(db: Database, cohort: { id: string; start: number }, range: InsightsRange, now: number): Promise<InsightsUsage> {
  const span = rangeDays(range, now, cohort.start);
  const from = span.from < addDays(span.to, -(MAX_DAYS - 1)) ? addDays(span.to, -(MAX_DAYS - 1)) : span.from;
  const to = span.to;
  const ids = await insightsUserIds(db, cohort.id);
  if (!ids.length) return { cohortId: cohort.id, from, to, rows: [] };
  const [use, opens] = await Promise.all([
    db.execute(sql`select user_id, day, kind, sum(count)::int as n from usage_daily where day between ${from} and ${to} and user_id in ${idList(ids)} group by user_id, day, kind`) as unknown as Promise<{ user_id: string; day: string; kind: string; n: number }[]>,
    db.execute(sql`select user_id, day, sum(count)::int as n from skill_opens_daily where day between ${from} and ${to} and user_id in ${idList(ids)} group by user_id, day`) as unknown as Promise<{ user_id: string; day: string; n: number }[]>,
  ]);
  const rows = new Map<string, InsightsUsageRow>();
  const row = (userId: string, day: string): InsightsUsageRow => {
    const k = `${userId}\n${day}`;
    let r = rows.get(k);
    if (!r) rows.set(k, (r = { userId, day, signIns: 0, joins: 0, guideOpens: 0, lessonPlays: 0 }));
    return r;
  };
  for (const u of use) {
    const r = row(u.user_id, u.day);
    if (u.kind === 'sign_in') r.signIns += num(u.n);
    else if (u.kind === 'session_join') r.joins += num(u.n);
    else if (u.kind === 'lesson_play') r.lessonPlays += num(u.n);
  }
  for (const o of opens) row(o.user_id, o.day).guideOpens += num(o.n);
  return {
    cohortId: cohort.id,
    from,
    to,
    rows: [...rows.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0)),
  };
}

/**
 * D-280: the cohort's learners' clicks, grouped by learner, event and what it named (two statements, both on
 * `learner_events_user_at`). Page views are read apart, as the distinct steps each learner opened.
 */
export async function insightsClicks(db: Database, cohortId: string): Promise<InsightsClicks> {
  const ids = await insightsUserIds(db, cohortId);
  if (!ids.length) return { cohortId, rows: [], opened: [] };
  const [rows, opened] = await Promise.all([
    db.execute(sql`
      select user_id, name, module_id, target, min(at) as first, max(at) as last from learner_events
      where user_id in ${idList(ids)} and name <> 'page_view'
      group by user_id, name, module_id, target
    `) as unknown as Promise<{ user_id: string; name: string; module_id: string | null; target: string | null; first: string | number; last: string | number }[]>,
    db.execute(sql`
      select distinct user_id, module_id, step_id from learner_events
      where user_id in ${idList(ids)} and name = 'page_view' and module_id is not null and step_id is not null
    `) as unknown as Promise<{ user_id: string; module_id: string; step_id: string }[]>,
  ]);
  return {
    cohortId,
    rows: rows
      .map((r) => ({ userId: r.user_id, name: r.name as LearnerEventName, moduleId: r.module_id, target: r.target, first: Number(r.first), last: Number(r.last) }))
      .sort((a, b) => a.first - b.first || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0)),
    opened: opened.map((o) => ({ userId: o.user_id, step: `${o.module_id}:${o.step_id}` })).sort((a, b) => (a.userId + a.step < b.userId + b.step ? -1 : 1)),
  };
}

/** D-281: the cohort's learners' merged watch rows (one statement, on the primary key's leading `user_id`). */
export async function insightsVideos(db: Database, cohortId: string): Promise<InsightsVideos> {
  const ids = await insightsUserIds(db, cohortId);
  if (!ids.length) return { cohortId, rows: [] };
  const rows = (await db.execute(sql`
    select user_id, module_id, video_id, watched_s, duration_s, visits, last_at, completed_at from video_watch
    where user_id in ${idList(ids)}
    order by user_id, module_id, video_id
  `)) as unknown as { user_id: string; module_id: string; video_id: string; watched_s: number; duration_s: number; visits: number; last_at: string | number; completed_at: string | number | null }[];
  return {
    cohortId,
    rows: rows.map((r) => ({ userId: r.user_id, moduleId: r.module_id, videoId: r.video_id, watchedS: num(r.watched_s), durationS: num(r.duration_s), visits: num(r.visits), lastAt: Number(r.last_at), completedAt: r.completed_at == null ? null : Number(r.completed_at) })),
  };
}

/**
 * D-282: the cohort's learners' active time over the range, summed per learner, program day (America/Chicago, as
 * `usage_daily`), step and surface (one statement, on the primary key's leading `user_id` and `bucket`).
 */
export async function insightsTime(db: Database, cohort: { id: string; start: number }, range: InsightsRange, now: number): Promise<InsightsTime> {
  const span = rangeDays(range, now, cohort.start);
  const from = span.from < addDays(span.to, -(MAX_DAYS - 1)) ? addDays(span.to, -(MAX_DAYS - 1)) : span.from;
  const ids = await insightsUserIds(db, cohort.id);
  if (!ids.length) return { cohortId: cohort.id, rows: [] };
  const rows = (await db.execute(sql`
    select user_id, to_char(to_timestamp(bucket / 1000.0) at time zone 'America/Chicago', 'YYYY-MM-DD') as day,
      module_id, step_id, surface, sum(seconds)::int as seconds, sum(watching)::int as watching, max(bucket) as last
    from learner_time
    where user_id in ${idList(ids)} and bucket >= ${programDayStart(from)} and bucket < ${programDayStart(addDays(span.to, 1))}
    group by 1, 2, 3, 4, 5
  `)) as unknown as { user_id: string; day: string; module_id: string; step_id: string; surface: string; seconds: number; watching: number; last: string | number }[];
  return {
    cohortId: cohort.id,
    rows: rows
      .map((r) => ({ userId: r.user_id, day: r.day, moduleId: r.module_id, stepId: r.step_id, surface: r.surface as LearnerSurface, seconds: num(r.seconds), watching: num(r.watching), last: Number(r.last) + BUCKET_MS }))
      .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : a.surface < b.surface ? -1 : a.surface > b.surface ? 1 : a.moduleId + a.stepId < b.moduleId + b.stepId ? -1 : 1)),
  };
}

const USER_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Active-time buckets read for one page: about two weeks of a busy learner's, more than 100 runs make. */
const TIMELINE_BUCKETS = 4_000;

/**
 * D-283: one learner's rows from every source before `before`, newest first: each source's newest `TIMELINE_PAGE`
 * (page views already one a day a step, as the timeline keeps them), so the merge's first 100 are exact. Seven
 * statements, each on its table's user index.
 */
export async function timelineSources(db: Database, userId: string, before: number): Promise<TimelineSources> {
  const lim = TIMELINE_PAGE + 1;
  type Ev = { at: string | number; name: string; module_id: string | null; step_id: string | null; target: string | null; data: Record<string, unknown> | null };
  const [opens, events, time, watch, checks, turnIns, signIns, last] = await Promise.all([
    db.execute(sql`
      select min(at) as at, 'page_view' as name, module_id, step_id, null as target, null as data from learner_events
      where user_id = ${userId} and name = 'page_view' and module_id is not null and step_id is not null and at < ${before}
      group by day, module_id, step_id order by 1 desc limit ${lim}
    `) as unknown as Promise<Ev[]>,
    db.execute(sql`
      select at, name, module_id, step_id, target, data from learner_events
      where user_id = ${userId} and name not in ('page_view', 'video_play') and at < ${before}
      order by at desc limit ${lim}
    `) as unknown as Promise<Ev[]>,
    db.execute(sql`
      select bucket, module_id, step_id, surface, seconds from learner_time
      where user_id = ${userId} and bucket < ${before} order by bucket desc limit ${TIMELINE_BUCKETS}
    `) as unknown as Promise<{ bucket: string | number; module_id: string; step_id: string; surface: string; seconds: number }[]>,
    db.execute(sql`
      select module_id, video_id, watched_s, duration_s, visits, last_at, completed_at from video_watch
      where user_id = ${userId} and last_at < ${before} order by last_at desc limit ${lim}
    `) as unknown as Promise<{ module_id: string; video_id: string; watched_s: number; duration_s: number; visits: number; last_at: string | number; completed_at: string | number | null }[]>,
    db.execute(sql`
      select checked_at as at, module_id, step_id, item_id from checklist_state
      where user_id = ${userId} and checked and checked_at is not null and checked_at < ${before} order by checked_at desc limit ${lim}
    `) as unknown as Promise<{ at: string | number; module_id: string; step_id: string; item_id: string }[]>,
    db.execute(sql`
      select created_at as at, module_id, kind from submissions
      where by_user_id = ${userId} and created_at < ${before} order by created_at desc limit ${lim}
    `) as unknown as Promise<{ at: string | number; module_id: string; kind: string }[]>,
    db.execute(sql`
      select day, count from usage_daily where user_id = ${userId} and kind = 'sign_in' order by day desc limit 400
    `) as unknown as Promise<{ day: string; count: number }[]>,
    db.select({ last: users.last }).from(users).where(eq(users.id, userId)).limit(1),
  ]);
  const ev = (e: Ev) => ({ at: Number(e.at), name: e.name as LearnerEventName, moduleId: e.module_id, stepId: e.step_id, target: e.target, data: e.data });
  return {
    events: [...opens.map(ev), ...events.map(ev)],
    time: time.map((t) => ({ bucket: Number(t.bucket), moduleId: t.module_id, stepId: t.step_id, surface: t.surface as LearnerSurface, seconds: num(t.seconds) })),
    watch: watch.map((w) => ({ moduleId: w.module_id, videoId: w.video_id, watchedS: num(w.watched_s), durationS: num(w.duration_s), visits: num(w.visits), lastAt: Number(w.last_at), completedAt: w.completed_at == null ? null : Number(w.completed_at) })),
    checks: checks.map((c) => ({ at: Number(c.at), moduleId: c.module_id, stepId: c.step_id, itemId: c.item_id })),
    turnIns: turnIns.map((t) => ({ at: Number(t.at), moduleId: t.module_id, kind: t.kind })),
    signIns: signIns.map((s) => ({ day: s.day, count: num(s.count) })),
    lastSignIn: last[0]?.last == null ? null : Number(last[0].last),
  };
}

/** D-283: one learner's timeline page. */
export async function insightsTimeline(db: Database, userId: string, before: number): Promise<InsightsTimeline> {
  return timelineRows(userId, await timelineSources(db, userId, before), before);
}

export function registerInsightsRoutes(scope: FastifyInstance): void {
  const read = { config: limit(CONSOLE_RATE.read), preHandler: [requireSession, requireConsole('users.read')] };
  const cohortParam = (req: FastifyRequest): string => String((req.params as Record<string, unknown>).cohortId ?? '');

  scope.get(INSIGHTS_PATHS.insightsSummary, read, async (req, reply): Promise<FastifyReply> => {
    if (!(await requireViewLearners(req, reply))) return reply;
    const db = getDb();
    const co = await cohortOf(db, cohortParam(req));
    if (!co) return consoleError(reply, 'not_found');
    const now = clock.now();
    return reply.send(await cached(`summary:${co.id}`, now, () => insightsSummary(db, co.id)));
  });

  scope.get(INSIGHTS_PATHS.insightsUsage, read, async (req, reply): Promise<FastifyReply> => {
    if (!(await requireViewLearners(req, reply))) return reply;
    const raw = (req.query as Record<string, unknown> | undefined)?.range;
    if (raw !== undefined && !isInsightsRange(raw)) return consoleError(reply, 'invalid_query', 'That range isn’t valid.');
    const range: InsightsRange = raw ?? 'cohort';
    const db = getDb();
    const co = await cohortOf(db, cohortParam(req));
    if (!co) return consoleError(reply, 'not_found');
    const now = clock.now();
    return reply.send(await cached(`usage:${co.id}:${range}:${programDay(now)}`, now, () => insightsUsage(db, co, range, now)));
  });

  scope.get(INSIGHTS_PATHS.insightsClicks, read, async (req, reply): Promise<FastifyReply> => {
    if (!(await requireViewLearners(req, reply))) return reply;
    const db = getDb();
    const co = await cohortOf(db, cohortParam(req));
    if (!co) return consoleError(reply, 'not_found');
    const now = clock.now();
    return reply.send(await cached(`clicks:${co.id}`, now, () => insightsClicks(db, co.id)));
  });

  scope.get(INSIGHTS_PATHS.insightsVideos, read, async (req, reply): Promise<FastifyReply> => {
    if (!(await requireViewLearners(req, reply))) return reply;
    const db = getDb();
    const co = await cohortOf(db, cohortParam(req));
    if (!co) return consoleError(reply, 'not_found');
    const now = clock.now();
    return reply.send(await cached(`videos:${co.id}`, now, () => insightsVideos(db, co.id)));
  });

  scope.get(INSIGHTS_PATHS.insightsTime, read, async (req, reply): Promise<FastifyReply> => {
    if (!(await requireViewLearners(req, reply))) return reply;
    const raw = (req.query as Record<string, unknown> | undefined)?.range;
    if (raw !== undefined && !isInsightsRange(raw)) return consoleError(reply, 'invalid_query', 'That range isn’t valid.');
    const range: InsightsRange = raw ?? 'cohort';
    const db = getDb();
    const co = await cohortOf(db, cohortParam(req));
    if (!co) return consoleError(reply, 'not_found');
    const now = clock.now();
    return reply.send(await cached(`time:${co.id}:${range}:${programDay(now)}`, now, () => insightsTime(db, co, range, now)));
  });

  // D-283: a learner's timeline. The person page shows any learner to whoever reads Learners, so the one check past the
  // guard is that the id names a learner (a staff id, or none, is 404). Not cached: a page is one person's, read once.
  scope.get(INSIGHTS_PATHS.insightsTimeline, read, async (req, reply): Promise<FastifyReply> => {
    if (!(await requireViewLearners(req, reply))) return reply;
    const userId = String((req.params as Record<string, unknown>).userId ?? '');
    const raw = (req.query as Record<string, unknown> | undefined)?.before;
    const before = raw === undefined ? Number.MAX_SAFE_INTEGER : Number(raw);
    if (!Number.isSafeInteger(before) || before <= 0) return consoleError(reply, 'invalid_query', 'That page isn’t valid.');
    if (!USER_ID.test(userId)) return consoleError(reply, 'not_found');
    const db = getDb();
    const [u] = await db.select({ kind: users.kind }).from(users).where(eq(users.id, userId)).limit(1);
    if (u?.kind !== 'learner') return consoleError(reply, 'not_found');
    return reply.send(await insightsTimeline(db, userId, before));
  });
}
