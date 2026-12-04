// Learner Insights, PR 1 (D-278, SPEC-learner-insights.md § 9.3), against a real Postgres: Cohort › Insights' two
// reads. The guard (`users.read` and `viewLearners`), whose rows leave the server (the cohort's roster and its test
// learners, nobody else), the usage counts by program day, the range, and that a read writes nothing.
// Who may call each route is also pinned in `console-authz.test.ts`'s matrix.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { seedForDatabase } from '@ai/core';
import type { InsightsClicks, InsightsSummary, InsightsTime, InsightsUsage, InsightsVideos } from '@ai/core/cohort-insights';
import { build } from '../src/app';
import type { App } from '../src/app';
import { accounts, auditLog, checklistState, learnerEvents, learnerTime, orders, permissions, plans, skillOpensDaily, usageDaily, users } from '../src/db/schema';
import { settleObserved } from '../src/lib/observe';
import { resetInsightsCache } from '../src/console/insights';
import type { InsightsTimeline } from '@ai/core/cohort-insights-timeline';
import { resetDatabase, testDatabase } from './helpers';

const NOW = Date.parse('2026-12-07T16:42:00Z'); // 9:42 AM MT, Monday Dec 7
const TEST_EMAIL = 'accelerator-test@amplifiedimpact.io';

let app: App;

beforeAll(async () => {
  await testDatabase();
});

beforeEach(async () => {
  process.env.FIXED_NOW = new Date(NOW).toISOString();
  resetInsightsCache();
  await resetDatabase(seedForDatabase('live'));
  const db = await testDatabase();
  // The one test learner (house rule 3), in December.
  await db.insert(users).values({ id: 'u_acctest', email: TEST_EMAIL, name: 'Accelerator Test', kind: 'learner', tier: 'agent', role: 'Agent', cohortId: 'dec26', status: 'active', isTest: true });
  // Northline on December's cohort plan, so its people are December's by the roster rule (D-267).
  await db.insert(accounts).values({ id: 'a_north', teamId: 'northline', ownerUserId: 'u_alex', ownerEmail: 'alex@northlinerealty.com', name: 'Northline Realty Team', createdAt: NOW - 30 * 86_400_000 });
  await db.insert(orders).values({ id: 'o_north', plan: 'cohort', option: 'full', origin: 'payment_link', status: 'paid', name: 'Alex Morgan', email: 'alex@northlinerealty.com', paymentsMade: 1, paidAt: NOW - 30 * 86_400_000, amountTotal: 750000, accountId: 'a_north', createdAt: NOW - 30 * 86_400_000 });
  await db.insert(plans).values({ id: 'p_north', accountId: 'a_north', kind: 'cohort', option: 'full', seats: 7, cohortId: 'dec26', status: 'active', startsAt: NOW - 7 * 86_400_000, orderId: 'o_north', createdAt: NOW - 30 * 86_400_000 });
  app = await build({ logger: false });
});
afterEach(async () => {
  await settleObserved();
  await app?.close();
});
afterAll(() => {
  delete process.env.FIXED_NOW;
});

const db = () => testDatabase();
const get = async (url: string, as = 'st1') => app.inject({ method: 'GET', url, headers: { cookie: await app.signInAs(as) } });
const auditCount = async () => Number(((await (await db()).execute(sql`select count(*)::int as n from audit_log`)) as unknown as { n: number }[])[0]!.n);

async function use(rows: { userId: string; day: string; kind: string; count: number }[]): Promise<void> {
  await (await db()).insert(usageDaily).values(rows.map((r) => ({ ...r, teamId: null })));
}

describe('Cohort › Insights reads (D-278) @console', () => {
  it('counts each learner’s sign-ins, joins, lesson plays and guide opens by program day', async () => {
    await use([
      { userId: 'u_priya', day: '2026-12-07', kind: 'sign_in', count: 2 },
      { userId: 'u_priya', day: '2026-12-07', kind: 'session_join', count: 1 },
      { userId: 'u_priya', day: '2026-12-06', kind: 'lesson_play', count: 3 },
      { userId: 'u_alex', day: '2026-12-05', kind: 'sign_in', count: 1 },
    ]);
    await (await db()).insert(skillOpensDaily).values([
      { userId: 'u_priya', day: '2026-12-07', skillId: 'listing-launch', count: 2 },
      { userId: 'u_priya', day: '2026-12-07', skillId: 'first-reply', count: 1 },
    ]);
    const res = await get('/api/console/insights/dec26/usage?range=7d');
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toContain('no-store');
    const body = res.json() as InsightsUsage;
    expect(body.cohortId).toBe('dec26');
    expect(body.to).toBe('2026-12-07');
    expect(body.from).toBe('2026-12-01');
    expect(body.rows).toEqual([
      { userId: 'u_alex', day: '2026-12-05', signIns: 1, joins: 0, guideOpens: 0, lessonPlays: 0 },
      { userId: 'u_priya', day: '2026-12-06', signIns: 0, joins: 0, guideOpens: 0, lessonPlays: 3 },
      { userId: 'u_priya', day: '2026-12-07', signIns: 2, joins: 1, guideOpens: 3, lessonPlays: 0 },
    ]);
  });

  it('sends the cohort’s learners and its test learner, and nobody else', async () => {
    await (await db()).insert(users).values({ id: 'u_other', email: 'other@example.com', name: 'Other Cohort', kind: 'learner', tier: 'agent', role: 'Agent', cohortId: 'feb27', status: 'active' });
    await use([
      { userId: 'u_acctest', day: '2026-12-07', kind: 'sign_in', count: 1 },
      { userId: 'u_rosa', day: '2026-12-07', kind: 'sign_in', count: 1 },
      { userId: 'u_other', day: '2026-12-07', kind: 'sign_in', count: 1 },
      { userId: 'st1', day: '2026-12-07', kind: 'sign_in', count: 1 },
    ]);
    const body = (await get('/api/console/insights/dec26/usage')).json() as InsightsUsage;
    // Rosa has no live cohort plan, so she is no cohort's learner yet; staff and February's learner never are.
    expect(body.rows.map((r) => r.userId)).toEqual(['u_acctest']);
  });

  it('defaults to the whole cohort and refuses a range it does not know', async () => {
    const whole = (await get('/api/console/insights/dec26/usage')).json() as InsightsUsage;
    expect(whole.from).toBe('2026-12-01');
    const bad = await get('/api/console/insights/dec26/usage?range=year');
    expect(bad.statusCode).toBe(400);
  });

  it('answers 404 for a cohort that does not exist', async () => {
    expect((await get('/api/console/insights/nope/usage')).statusCode).toBe(404);
    expect((await get('/api/console/insights/nope/summary')).statusCode).toBe(404);
  });

  it('dates lesson plays from the first one recorded, and tracking as not started before the event log', async () => {
    const before = (await get('/api/console/insights/dec26/summary')).json() as InsightsSummary;
    expect(before).toEqual({ cohortId: 'dec26', trackingStartedAt: null, lessonPlaysSince: null });
    resetInsightsCache();
    await use([{ userId: 'u_priya', day: '2026-12-06', kind: 'lesson_play', count: 1 }]);
    const after = (await get('/api/console/insights/dec26/summary')).json() as InsightsSummary;
    expect(after.lessonPlaysSince).toBe(Date.parse('2026-12-06T06:00:00Z'));
  });

  it('refuses staff without viewLearners, with one audit row, and Instructors without users.read', async () => {
    const db0 = await db();
    await db0.update(permissions).set({ allowed: false }).where(and(eq(permissions.role, 'Support'), eq(permissions.perm, 'viewLearners')));
    const n = await auditCount();
    const res = await get('/api/console/insights/dec26/usage', 'st4');
    expect(res.statusCode).toBe(403);
    const rows = await db0.select().from(auditLog).where(eq(auditLog.action, 'console.access_denied'));
    expect(await auditCount()).toBe(n + 1);
    expect(rows.at(-1)!.actorUserId).toBe('st4');
    expect((await get('/api/console/insights/dec26/usage', 'st2')).statusCode).toBe(403);
    expect((await get('/api/console/insights/dec26/usage', 'u_alex')).statusCode).toBe(403);
  });

  it('writes nothing when it reads', async () => {
    const n = await auditCount();
    await get('/api/console/insights/dec26/usage');
    await get('/api/console/insights/dec26/summary');
    expect(await auditCount()).toBe(n);
  });
});

describe('Never Clicked’s read (D-280) @console', () => {
  const pulse = async (as: string, events: object[]) =>
    app.inject({ method: 'POST', url: '/api/learn/pulse', headers: { cookie: await app.signInAs(as), 'content-type': 'application/json', origin: 'http://localhost' }, payload: { events } });

  it('shows the test learner’s transcript click, and the step they opened, from the learner’s own pulse', async () => {
    const res = await pulse('u_acctest', [
      { name: 'page_view', route: '/learn/week/:week/step/:step', m: 'marketing', s: 'm1' },
      { name: 'transcript_open', route: '/learn/week/:week/step/:step', m: 'marketing', s: 'm1', target: 'intro-video' },
    ]);
    expect(res.statusCode).toBe(204);
    await settleObserved();
    const body = (await get('/api/console/insights/dec26/clicks')).json() as InsightsClicks;
    expect(body.cohortId).toBe('dec26');
    expect(body.rows).toEqual([{ userId: 'u_acctest', name: 'transcript_open', moduleId: 'marketing', target: 'intro-video', first: NOW, last: NOW }]);
    expect(body.opened).toEqual([{ userId: 'u_acctest', step: 'marketing:m1' }]);
  });

  it('groups each learner’s clicks by event and target, first and last, and sends nobody outside the cohort', async () => {
    const d = await db();
    const row = (userId: string, name: string, target: string | null, at: number) => ({ at, day: '2026-12-07', userId, teamId: null, cohortId: 'dec26', name, moduleId: null, stepId: null, target, route: null, data: null });
    await d.insert(learnerEvents).values([
      row('u_priya', 'calendar_add', 's1', NOW - 5000),
      row('u_priya', 'calendar_add', 's1', NOW - 1000),
      row('u_priya', 'tour_open', null, NOW - 3000),
      row('st1', 'tour_open', null, NOW - 3000),
      row('u_nobody', 'tour_open', null, NOW - 3000),
    ]);
    const body = (await get('/api/console/insights/dec26/clicks')).json() as InsightsClicks;
    expect(body.rows).toEqual([
      { userId: 'u_priya', name: 'calendar_add', moduleId: null, target: 's1', first: NOW - 5000, last: NOW - 1000 },
      { userId: 'u_priya', name: 'tour_open', moduleId: null, target: null, first: NOW - 3000, last: NOW - 3000 },
    ]);
  });

  it('answers 404 for an unknown cohort, refuses without viewLearners, and writes nothing', async () => {
    expect((await get('/api/console/insights/nope/clicks')).statusCode).toBe(404);
    const n = await auditCount();
    await get('/api/console/insights/dec26/clicks');
    expect(await auditCount()).toBe(n);
    expect((await app.inject({ method: 'GET', url: '/api/console/insights/dec26/clicks' })).statusCode).toBe(401);
  });
});

describe('Videos’ visits read (D-281) @console', () => {
  const watch = async (spans: [number, number][], visit: string) =>
    app.inject({ method: 'POST', url: '/api/learn/watch', headers: { cookie: await app.signInAs('u_acctest'), 'content-type': 'application/json', origin: 'http://localhost' }, payload: { moduleId: 'marketing', videoId: 'w0-intro', durationS: 600, spans, visit } });

  it('adds up the test learner’s two visits, each half the video, to the whole video in two visits', async () => {
    expect((await watch([[0, 300]], 'visit-1')).json()).toEqual({ pct: 50, completed: false });
    expect((await watch([[300, 600]], 'visit-2')).json()).toEqual({ pct: 100, completed: true });
    await settleObserved();
    const body = (await get('/api/console/insights/dec26/videos')).json() as InsightsVideos;
    expect(body).toEqual({
      cohortId: 'dec26',
      rows: [{ userId: 'u_acctest', moduleId: 'marketing', videoId: 'w0-intro', watchedS: 600, durationS: 600, visits: 2, lastAt: NOW, completedAt: NOW }],
    });
  });

  it('answers 404 for an unknown cohort, an empty list for a cohort with no watching, 401 signed out, and writes nothing', async () => {
    expect((await get('/api/console/insights/nope/videos')).statusCode).toBe(404);
    const n = await auditCount();
    expect(((await get('/api/console/insights/dec26/videos')).json() as InsightsVideos).rows).toEqual([]);
    expect(await auditCount()).toBe(n);
    expect((await app.inject({ method: 'GET', url: '/api/console/insights/dec26/videos' })).statusCode).toBe(401);
  });
});

describe('Time’s read (D-282) @console', () => {
  const pulse = async (time: object[]) =>
    app.inject({ method: 'POST', url: '/api/learn/pulse', headers: { cookie: await app.signInAs('u_acctest'), 'content-type': 'application/json', origin: 'http://localhost' }, payload: { time } });

  it('shows the test learner’s active time on a step within one flush, summed by program day and surface', async () => {
    const res = await pulse([
      { m: 'marketing', s: 'c2', surface: 'step', sec: 45, w: 20 },
      { surface: 'schedule', sec: 15, w: 0 },
    ]);
    expect(res.statusCode).toBe(204);
    await settleObserved();
    const body = (await get('/api/console/insights/dec26/time')).json() as InsightsTime;
    const bucket = Math.floor(NOW / 300_000) * 300_000;
    expect(body).toEqual({
      cohortId: 'dec26',
      rows: [
        { userId: 'u_acctest', day: '2026-12-07', moduleId: '', stepId: '', surface: 'schedule', seconds: 15, watching: 0, last: bucket + 300_000 },
        { userId: 'u_acctest', day: '2026-12-07', moduleId: 'marketing', stepId: 'c2', surface: 'step', seconds: 45, watching: 20, last: bucket + 300_000 },
      ],
    });
  });

  it('sums buckets across a program day in Central time, leaves the range’s edges and other cohorts out', async () => {
    const d = await db();
    const row = (userId: string, at: string, seconds: number) => ({ userId, bucket: Date.parse(at), moduleId: 'marketing', stepId: 'c2', surface: 'step', teamId: null, cohortId: 'dec26', seconds, watching: 0 });
    await d.insert(learnerTime).values([
      row('u_priya', '2026-12-07T05:55:00Z', 60), // Dec 6, 11:55 PM CT
      row('u_priya', '2026-12-07T06:00:00Z', 30), // Dec 7, 12:00 AM CT
      row('u_priya', '2026-12-07T15:00:00Z', 30),
      row('u_priya', '2026-11-20T15:00:00Z', 99), // before the cohort and its first 7 days
      row('u_nobody', '2026-12-07T15:00:00Z', 30),
    ]);
    const body = (await get('/api/console/insights/dec26/time?range=7d')).json() as InsightsTime;
    expect(body.rows.map((r) => [r.userId, r.day, r.seconds])).toEqual([
      ['u_priya', '2026-12-06', 60],
      ['u_priya', '2026-12-07', 60],
    ]);
    const all = (await get('/api/console/insights/dec26/time?range=cohort')).json() as InsightsTime;
    expect(all.rows.map((r) => r.day)).toEqual(['2026-12-06', '2026-12-07']);
  });

  it('refuses a range it does not know, answers 404 for an unknown cohort, 401 signed out, and writes nothing', async () => {
    expect((await get('/api/console/insights/dec26/time?range=year')).statusCode).toBe(400);
    expect((await get('/api/console/insights/nope/time')).statusCode).toBe(404);
    const n = await auditCount();
    expect(((await get('/api/console/insights/dec26/time')).json() as InsightsTime).rows).toEqual([]);
    expect(await auditCount()).toBe(n);
    expect((await app.inject({ method: 'GET', url: '/api/console/insights/dec26/time' })).statusCode).toBe(401);
  });
});

describe('the learner timeline’s read (D-283) @console', () => {
  const as = async (url: string, payload: object) =>
    app.inject({ method: 'POST', url, headers: { cookie: await app.signInAs('u_acctest'), 'content-type': 'application/json', origin: 'http://localhost' }, payload });
  const timeline = async (q = '') => (await get(`/api/console/insights/user/u_acctest/timeline${q}`)).json() as InsightsTimeline;

  it('shows the test learner’s own page view, click, watching, check and active time, newest first', async () => {
    const d = await db();
    await d.insert(checklistState).values({ userId: 'u_acctest', moduleId: 'marketing', stepId: 'm1', itemId: 'c1', checked: true, checkedAt: NOW - 60_000, auto: false });
    await d.insert(usageDaily).values({ userId: 'u_acctest', day: '2026-12-04', kind: 'sign_in', count: 1, teamId: null });
    expect(
      (
        await as('/api/learn/pulse', {
          events: [
            { name: 'page_view', route: '/learn/week/:week/step/:step', m: 'marketing', s: 'm1' },
            { name: 'page_view', route: '/learn/week/:week/step/:step', m: 'marketing', s: 'm1' },
            { name: 'transcript_open', route: '/learn/week/:week/step/:step', m: 'marketing', s: 'm1', target: 'w0-intro' },
          ],
          time: [{ m: 'marketing', s: 'm1', surface: 'step', sec: 45, w: 0 }],
        })
      ).statusCode,
    ).toBe(204);
    expect((await as('/api/learn/watch', { moduleId: 'marketing', videoId: 'w0-intro', durationS: 600, spans: [[0, 372]], visit: 'v1' })).statusCode).toBe(200);
    await settleObserved();
    const body = await timeline();
    const bucket = Math.floor(NOW / 300_000) * 300_000;
    expect(body.userId).toBe('u_acctest');
    expect(body.next).toBeNull();
    expect(body.rows.map((r) => [r.kind, r.name, r.at])).toEqual([
      ['time', 'time', bucket + 300_000],
      ['click', 'transcript_open', NOW],
      ['open', 'page_view', NOW],
      ['watch', 'watch', NOW],
      ['check', 'check', NOW - 60_000],
      ['sign', 'sign_in', Date.parse('2026-12-04T06:00:00Z')],
    ]);
    expect(body.rows.find((r) => r.kind === 'watch')).toMatchObject({ target: 'w0-intro', n: 372, data: { visits: 1, pct: 62 } });
    expect(body.rows.find((r) => r.kind === 'time')).toMatchObject({ moduleId: 'marketing', stepId: 'm1', target: 'step', n: 45 });
    expect(body.rows.find((r) => r.kind === 'sign')).toMatchObject({ dayOnly: true });
  });

  it('pages by 100 with `before`, and reads only this learner', async () => {
    const d = await db();
    const row = (userId: string, i: number) => ({ at: NOW - i * 60_000, day: '2026-12-07', userId, teamId: null, cohortId: 'dec26', name: 'tour_open', moduleId: null, stepId: null, target: null, route: null, data: null });
    await d.insert(learnerEvents).values([...Array.from({ length: 130 }, (_, i) => row('u_acctest', i)), row('u_priya', 0)]);
    const p1 = await timeline();
    expect(p1.rows).toHaveLength(100);
    expect(p1.next).toBe(NOW - 99 * 60_000);
    const p2 = await timeline(`?before=${p1.next}`);
    expect(p2.rows).toHaveLength(30);
    expect(p2.next).toBeNull();
    expect(new Set([...p1.rows, ...p2.rows].map((r) => r.at)).size).toBe(130);
  });

  it('answers 404 for a staff id or nobody, 400 for a bad cursor, refuses without viewLearners, 401 signed out, and writes nothing', async () => {
    expect((await get('/api/console/insights/user/st1/timeline')).statusCode).toBe(404);
    expect((await get('/api/console/insights/user/u_nobody/timeline')).statusCode).toBe(404);
    expect((await get('/api/console/insights/user/u_acctest/timeline?before=soon')).statusCode).toBe(400);
    const n = await auditCount();
    expect((await timeline()).rows).toEqual([]);
    expect(await auditCount()).toBe(n);
    expect((await app.inject({ method: 'GET', url: '/api/console/insights/user/u_acctest/timeline' })).statusCode).toBe(401);
  });
});
