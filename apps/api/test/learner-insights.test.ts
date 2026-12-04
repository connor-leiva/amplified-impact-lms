// Learner Insights, PR 2 (D-279, SPEC-learner-insights.md §§ 5, 6, 7, 8, 9, 10), against a real Postgres and a fixed
// clock: the two learner writes (`POST /api/learn/pulse`, `POST /api/learn/watch`), the server-side events beside a
// download, a join and a skill open, `lesson_play`, and the 400-day prune. The only learner who acts is the one test
// learner, accelerator-test@amplifiedimpact.io (house rule 3), on the demo seed's Northline team.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { MASQUERADE_PATHS, seedForDatabase } from '@ai/core';
import { build } from '../src/app';
import type { App } from '../src/app';
import { accounts, learnerEvents, learnerTime, orders, plans, usageDaily, users, videoWatch } from '../src/db/schema';
import { trackingStartedAt } from '../src/console/insights';
import { pruneEmailAndUsage } from '../src/jobs/prune-logs';
import { resetLearnerEventCaches } from '../src/lib/learner-events';
import { settleObserved } from '../src/lib/observe';
import { LEARN_PULSE_PATH, LEARN_WATCH_PATH, resetLearnerInsightCaches } from '../src/routes/learner-insights';
import { resetS3 } from '../src/storage';
import { startFakeBucket } from './fake-bucket';
import type { FakeBucket } from './fake-bucket';
import { resetDatabase, testDatabase } from './helpers';

const NOW = Date.parse('2026-12-07T16:42:00Z'); // 9:42 AM MT, Monday Dec 7
const BUCKET = Date.parse('2026-12-07T16:40:00Z');
const TEST_EMAIL = 'accelerator-test@amplifiedimpact.io';
const ME = 'u_acctest';
// The demo seed's published, Agent-tier AI Employee: open to the test learner, as a course week would be.
const WEEK = 'marketing';
const ORIGIN = 'http://localhost';
const S3_KEYS = ['S3_REGION', 'S3_ENDPOINT', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_BUCKET'] as const;

let app: App;
let bucket: FakeBucket;
let savedEnv: Record<string, string | undefined> = {};

const at = (t: number): void => void (process.env.FIXED_NOW = new Date(t).toISOString());
const db = () => testDatabase();

beforeAll(async () => {
  await testDatabase();
  bucket = await startFakeBucket();
});

beforeEach(async () => {
  at(NOW);
  resetLearnerEventCaches();
  resetLearnerInsightCaches();
  bucket.anyKey = true;
  savedEnv = {};
  for (const k of S3_KEYS) {
    savedEnv[k] = process.env[k];
    process.env[k] = bucket.env[k];
  }
  resetS3();
  await resetDatabase(seedForDatabase('live'));
  const d = await db();
  // The one test learner (house rule 3), on Northline's December plan, with early access so a week is open to watch.
  await d.insert(users).values({ id: ME, email: TEST_EMAIL, name: 'Accelerator Test', kind: 'learner', tier: 'agent', role: 'Agent', teamId: 'northline', cohortId: 'dec26', status: 'active', isTest: true, earlyAccess: true });
  await d.insert(accounts).values({ id: 'a_north', teamId: 'northline', ownerUserId: 'u_alex', ownerEmail: 'alex@northlinerealty.com', name: 'Northline Realty Team', createdAt: NOW - 30 * 86_400_000 });
  await d.insert(orders).values({ id: 'o_north', plan: 'cohort', option: 'full', origin: 'payment_link', status: 'paid', name: 'Alex Morgan', email: 'alex@northlinerealty.com', paymentsMade: 1, paidAt: NOW - 30 * 86_400_000, amountTotal: 750000, accountId: 'a_north', createdAt: NOW - 30 * 86_400_000 });
  await d.insert(plans).values({ id: 'p_north', accountId: 'a_north', kind: 'cohort', option: 'full', seats: 7, cohortId: 'dec26', status: 'active', startsAt: NOW - 7 * 86_400_000, orderId: 'o_north', createdAt: NOW - 30 * 86_400_000 });
  app = await build({ logger: false });
});

afterEach(async () => {
  await settleObserved();
  await app?.close();
  for (const k of S3_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  resetS3();
});

afterAll(async () => {
  delete process.env.FIXED_NOW;
  await bucket?.close();
});

async function post(url: string, payload: unknown, as = ME, cookie?: string) {
  const res = await app.inject({ method: 'POST', url, headers: { cookie: cookie ?? (await app.signInAs(as)), 'content-type': 'application/json', origin: ORIGIN }, payload: payload as object });
  await settleObserved();
  return res;
}
const get = async (url: string, as = ME, headers: Record<string, string> = {}) => {
  const res = await app.inject({ method: 'GET', url, headers: { cookie: await app.signInAs(as), ...headers } });
  await settleObserved();
  return res;
};
const events = async () => (await db()).select().from(learnerEvents).orderBy(learnerEvents.id);
const time = async () => (await db()).select().from(learnerTime);
const count = async (table: string) => Number(((await (await db()).execute(sql.raw(`select count(*)::int as n from ${table}`))) as unknown as { n: number }[])[0]!.n);
const watch = (spans: [number, number][], visit = 'v1', durationS = 600, videoId = 'w0-intro') => post(LEARN_WATCH_PATH, { moduleId: WEEK, videoId, durationS, spans, visit });

describe('POST /api/learn/pulse (D-279) @g9', () => {
  it('stores active time in the server’s five-minute bucket and the browser’s events, stamped by the server', async () => {
    const res = await post(LEARN_PULSE_PATH, {
      time: [{ m: WEEK, s: 'c2', surface: 'step', sec: 45, w: 20 }],
      events: [{ name: 'transcript_open', m: WEEK, s: 'c2', target: 'w0-intro', route: '/learn/week/:week/step/:step' }],
    });
    expect(res.statusCode).toBe(204);
    expect(await time()).toEqual([{ userId: ME, bucket: BUCKET, moduleId: WEEK, stepId: 'c2', surface: 'step', teamId: 'northline', cohortId: 'dec26', seconds: 45, watching: 20 }]);
    const [e] = await events();
    expect(e).toMatchObject({ at: NOW, day: '2026-12-07', userId: ME, teamId: 'northline', cohortId: 'dec26', name: 'transcript_open', moduleId: WEEK, stepId: 'c2', target: 'w0-intro', route: '/learn/week/:week/step/:step', data: null });
  });

  it('drops an unknown name, a server-only name and a raw URL silently, still answering 204', async () => {
    const res = await post(LEARN_PULSE_PATH, { events: [{ name: 'made_up' }, { name: 'download_vault', target: 'r1' }, { name: 'page_view', route: 'https://x.example/learn?a=1' }, { name: 'tour_open' }] });
    expect(res.statusCode).toBe(204);
    expect((await events()).map((e) => e.name)).toEqual(['tour_open']);
  });

  it('adds up in the bucket, capped at 300 seconds, and 150 seconds a minute per learner', async () => {
    await post(LEARN_PULSE_PATH, { time: [{ surface: 'home', sec: 120, w: 0 }] });
    await post(LEARN_PULSE_PATH, { time: [{ surface: 'home', sec: 120, w: 0 }] });
    expect((await time())[0]!.seconds).toBe(150);
    at(NOW + 61_000);
    await post(LEARN_PULSE_PATH, { time: [{ surface: 'home', sec: 120, w: 0 }] });
    await post(LEARN_PULSE_PATH, { time: [{ surface: 'home', sec: 20, w: 0 }] });
    expect((await time())[0]!.seconds).toBe(290);
    at(NOW + 122_000);
    await post(LEARN_PULSE_PATH, { time: [{ surface: 'home', sec: 120, w: 0 }] });
    expect((await time())[0]!.seconds).toBe(300);
  });

  it('writes nothing for staff, and answers 204', async () => {
    const res = await post(LEARN_PULSE_PATH, { time: [{ surface: 'home', sec: 30, w: 0 }], events: [{ name: 'tour_open' }] }, 'st1');
    expect(res.statusCode).toBe(204);
    expect(await count('learner_time')).toBe(0);
    expect(await count('learner_events')).toBe(0);
  });

  it('is rate limited to 6 a minute per session', async () => {
    const cookie = await app.signInAs(ME);
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await post(LEARN_PULSE_PATH, { events: [] }, ME, cookie)).statusCode);
    expect(codes).toEqual([204, 204, 204, 204, 204, 204, 429]);
  });

  it('refuses another origin and a body over 16 KB', async () => {
    const cross = await app.inject({ method: 'POST', url: LEARN_PULSE_PATH, headers: { cookie: await app.signInAs(ME), 'content-type': 'application/json', origin: 'https://evil.example' }, payload: {} });
    expect(cross.statusCode).toBe(403);
    expect((await post(LEARN_PULSE_PATH, { events: [{ name: 'tour_open', target: 'x'.repeat(17_000) }] })).statusCode).toBe(413);
  });
});

describe('POST /api/learn/watch (D-279) @g9', () => {
  it('unions visits: 0 to 50 percent, then 50 to 100 percent, is the whole video and Finished once', async () => {
    const a = await watch([[0, 300]], 'v1');
    expect(a.json()).toEqual({ pct: 50, completed: false });
    const b = await watch([[300, 600]], 'v2');
    expect(b.json()).toEqual({ pct: 100, completed: true });
    const [row] = await (await db()).select().from(videoWatch);
    expect(row).toMatchObject({ userId: ME, moduleId: WEEK, videoId: 'w0-intro', spans: [[0, 600]], durationS: 600, watchedS: 600, visits: 2, lastVisit: 'v2', firstAt: NOW, lastAt: NOW, completedAt: NOW });
    expect((await events()).map((e) => e.name)).toEqual(['video_play', 'video_play', 'video_complete']);
    expect((await events()).at(-1)!.data).toEqual({ watchedS: 600, durationS: 600 });
  });

  it('is idempotent: the same spans twice change nothing, and a replay never inflates', async () => {
    await watch([[0, 200]], 'v1');
    const again = await watch([[0, 200]], 'v1');
    expect(again.json()).toEqual({ pct: 33, completed: false });
    await watch([[50, 150]], 'v1');
    const [row] = await (await db()).select().from(videoWatch);
    expect([row!.watchedS, row!.visits]).toEqual([200, 1]);
  });

  it('crosses Finished at 90 percent, the checklist’s threshold, not before', async () => {
    expect((await watch([[0, 539]])).json()).toEqual({ pct: 90, completed: false });
    expect((await watch([[0, 540]])).json()).toEqual({ pct: 90, completed: true });
  });

  it('starts over when the video is replaced (its duration moved more than 2 seconds)', async () => {
    await watch([[0, 600]], 'v1');
    const res = await watch([[0, 60]], 'v2', 900);
    expect(res.json()).toEqual({ pct: 7, completed: false });
    const [row] = await (await db()).select().from(videoWatch);
    expect([row!.durationS, row!.watchedS, row!.completedAt]).toEqual([900, 60, null]);
  });

  it('counts one lesson_play per visit, not per post', async () => {
    await watch([[0, 10]], 'v1');
    await watch([[10, 20]], 'v1');
    await watch([[20, 30]], 'v2');
    const [u] = await (await db()).select().from(usageDaily).where(eq(usageDaily.kind, 'lesson_play'));
    expect(u).toMatchObject({ userId: ME, day: '2026-12-07', count: 2 });
  });

  it('refuses staff and a bad body, and writes nothing', async () => {
    expect((await post(LEARN_WATCH_PATH, { moduleId: WEEK, videoId: 'v', durationS: 60, spans: [], visit: 'x' }, 'st1')).statusCode).toBe(403);
    expect((await post(LEARN_WATCH_PATH, { moduleId: WEEK, videoId: 'v', durationS: 0, spans: [], visit: 'x' })).statusCode).toBe(400);
    expect((await post(LEARN_WATCH_PATH, { moduleId: WEEK, videoId: 'v', durationS: 60, spans: [[0, 'a']], visit: 'x' })).statusCode).toBe(400);
    expect(await count('video_watch')).toBe(0);
    expect(await count('learner_events')).toBe(0);
  });

  it('refuses a module the learner may not open', async () => {
    expect((await post(LEARN_WATCH_PATH, { moduleId: 'no-such-week', videoId: 'v', durationS: 60, spans: [[0, 5]], visit: 'x' })).statusCode).toBe(403);
  });
});

describe('Server-side events (D-279) @g9', () => {
  it('writes one download_vault per learner download, none for HEAD, a later range, or staff', async () => {
    expect((await get('/api/files/resource/r1')).statusCode).toBe(200);
    await app.inject({ method: 'HEAD', url: '/api/files/resource/r1', headers: { cookie: await app.signInAs(ME) } });
    await get('/api/files/resource/r1', ME, { range: 'bytes=100-' });
    await get('/api/files/resource/r1', ME, { 'if-none-match': '"x"' });
    await get('/api/files/resource/r1', 'st1');
    await settleObserved();
    const rows = await events();
    expect(rows.map((e) => [e.name, e.target, e.userId])).toEqual([['download_vault', 'r1', ME]]);
  });

  it('writes nothing to audit_log from any of it', async () => {
    const n = await count('audit_log');
    await post(LEARN_PULSE_PATH, { time: [{ surface: 'home', sec: 10, w: 0 }], events: [{ name: 'tour_open' }] });
    await watch([[0, 10]]);
    await get('/api/files/resource/r1');
    expect(await count('audit_log')).toBe(n);
  });
});

describe('A masquerade writes nothing to Learner Insights (D-279, spec § 8) @g9', () => {
  it('records no pulse, watch or download while staff look as the learner', async () => {
    const start = await post(MASQUERADE_PATHS.start, { targetUserId: ME, reason: 'Checking Insights records nothing here.' }, 'st1');
    expect(start.statusCode).toBe(201);
    // The browser after Start: the masquerade's own session cookie and `ai_msq`, as the start answer sets them.
    const cookie = [start.headers['set-cookie']].flat().filter(Boolean).map((l) => String(l).split(';')[0]).join('; ');
    expect(cookie).toContain('ai_msq=');
    const audits = await count('audit_log');
    // MASQUERADE_QUIET_WRITES: both reach their handler, which answers 204 and writes nothing, and no blocked-attempt
    // row is added to audit_log.
    expect((await post(LEARN_PULSE_PATH, { time: [{ surface: 'home', sec: 10, w: 0 }], events: [{ name: 'tour_open' }] }, ME, cookie)).statusCode).toBe(204);
    expect((await post(LEARN_WATCH_PATH, { moduleId: WEEK, videoId: 'w0-intro', durationS: 600, spans: [[0, 60]], visit: 'm1' }, ME, cookie)).statusCode).toBe(204);
    expect(await count('audit_log')).toBe(audits);
    await app.inject({ method: 'GET', url: '/api/files/resource/r1', headers: { cookie } });
    await settleObserved();
    expect(await count('learner_time')).toBe(0);
    expect(await count('learner_events')).toBe(0);
    expect(await count('video_watch')).toBe(0);
  });
});

describe('Retention (D-279, spec § 10) @g9', () => {
  it('prunes all three tables after 400 days, and nothing sooner', async () => {
    await post(LEARN_PULSE_PATH, { time: [{ surface: 'home', sec: 10, w: 0 }], events: [{ name: 'tour_open' }] });
    await watch([[0, 10]]);
    const d = await db();
    expect((await pruneEmailAndUsage(d, NOW + 399 * 86_400_000)).insights).toEqual({ events: 0, time: 0, watch: 0 });
    expect((await pruneEmailAndUsage(d, NOW + 401 * 86_400_000)).insights).toEqual({ events: 1, time: 0, watch: 1 });
    expect(await count('audit_log')).toBeGreaterThanOrEqual(0);
  });

  it('keeps the go-live: the first event and the first time bucket outlive retention, so Tracking Started never moves', async () => {
    const first = NOW;
    await post(LEARN_PULSE_PATH, { time: [{ surface: 'home', sec: 10, w: 0 }], events: [{ name: 'tour_open' }] });
    at(NOW + 86_400_000);
    await post(LEARN_PULSE_PATH, { time: [{ surface: 'home', sec: 20, w: 0 }], events: [{ name: 'tour_open' }] });
    const d = await db();
    const started = await trackingStartedAt(d);
    expect(started).toBe(BUCKET);
    expect(started).toBeLessThanOrEqual(first);
    expect((await pruneEmailAndUsage(d, NOW + 500 * 86_400_000)).insights).toEqual({ events: 1, time: 1, watch: 0 });
    expect(await count('learner_events')).toBe(1);
    expect(await count('learner_time')).toBe(1);
    expect(await trackingStartedAt(d)).toBe(started);
    // Run again: the kept rows stay kept.
    expect((await pruneEmailAndUsage(d, NOW + 900 * 86_400_000)).insights).toEqual({ events: 0, time: 0, watch: 0 });
    expect(await trackingStartedAt(d)).toBe(started);
  });
});
