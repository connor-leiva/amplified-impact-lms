// D-277: a session replay uploaded through Attach Replay streams from `GET /api/files/course/<key>`, same-origin, to
// the learners whose snapshot carries that replay's link (`learnerReplayUrl`, `redactSession`), and to staff. It is
// never week Media, so the week's own rule (`v3WeekDraws`) never sees it.
//
// Through `app.inject` with real sessions, a real Postgres and the in-memory bucket (`fake-bucket.ts`), on the
// production course after the deploy's release plan, at Dec 5: Week 1 (its build Dec 2) open, Week 2 still locked.
//
//   1. A learner in the cohort, the replay published and visible: 200 inline, a Range is 206, a private cache.
//   2. The same learner, refused with the routes' one 404: a replay still processing, a Hidden one, one whose week is
//      still locked (until staff set it Published), another cohort's, and a key no session names.
//   3. A learner without the course, and one of another cohort: 404. Staff: every session's replay.
//   4. Relative and absolute links both name the key; the route reads nothing from the bucket for a refusal.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db, Learner, Session } from '@ai/core';
import { seedProduction } from '@ai/core/seed/curriculum';
import { planReleaseV1 } from '@ai/core/seed/release-plan-v1';
import { build } from '../src/app';
import type { App } from '../src/app';
import { provisionOrder } from '../src/billing/provision';
import type { Database } from '../src/db/client';
import { orders, sessions, users } from '../src/db/schema';
import { resetS3 } from '../src/storage';
import { startFakeBucket } from './fake-bucket';
import type { FakeBucket } from './fake-bucket';
import { resetDatabase, testDatabase } from './helpers';

const MT = (iso: string): number => Date.parse(`${iso}-07:00`);
const BOUGHT = MT('2026-11-14T14:00:00');
/** Dec 5: Week 1's build (Dec 2) is over and its week open; Week 2 (Dec 9) is still locked. */
const DEC5 = MT('2026-12-05T10:00:00');
const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };
const OTHER: Learner = { id: 'u_other', name: 'Other Cohort', email: 'other@example.test', tier: 'team', role: 'Team Owner', teamId: null, cohortId: 'feb27', joined: BOUGHT, last: null, status: 'active', progress: {} };

const KEY = {
  /** Week 1's build: ready, visibility not set (after the week opens), Week 1 open. Linked by its absolute address. */
  published: 'uploads/2026/12/bbbbbbbb-0000-4000-8000-000000000001.mp4',
  /** Week 1's office hour: linked, but its replay still processing. */
  processing: 'uploads/2026/12/bbbbbbbb-0000-4000-8000-000000000002.mp4',
  /** Week 2's office hour: ready, Hidden. */
  hidden: 'uploads/2026/12/bbbbbbbb-0000-4000-8000-000000000003.mp4',
  /** Week 2's build: ready, after the week opens, and Week 2 is still locked on Dec 5. */
  lockedWeek: 'uploads/2026/12/bbbbbbbb-0000-4000-8000-000000000004.mp4',
  /** February's Session 1: ready and Published, another cohort's. */
  otherCohort: 'uploads/2026/12/bbbbbbbb-0000-4000-8000-000000000005.mp4',
  /** In the bucket, named by no session and no block. */
  random: 'uploads/2026/12/bbbbbbbb-0000-4000-8000-000000000006.mp4',
} as const;
const VIDEO = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7) % 256));
const route = (key: string) => `/api/files/course/${key}`;

let handle: Database;
let bucket: FakeBucket;
let app: App;
const cookies = new Map<string, string>();

const at = (t: number): void => {
  process.env.FIXED_NOW = new Date(t).toISOString();
};
const get = (url: string, who: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url, headers: { cookie: cookies.get(who)!, ...headers } });

const replayOf = (s: Session, key: string, x: Partial<Session>, absolute = false): Session => ({
  ...s,
  replayUrl: absolute ? `https://lms.example.test${route(key)}` : route(key),
  ...x,
});

async function setUp(): Promise<void> {
  const db: Db = planReleaseV1(seedProduction({ owner: { name: 'Connor Leiva', email: 'connor@amplifiedimpact.io' } })).db;
  db.users.push(OTHER);
  if (!db.cohorts.some((c) => c.id === 'feb27')) db.cohorts.push({ ...db.cohorts[0]!, id: 'feb27', name: 'February 2027' });
  const s1 = db.sessions.find((s) => s.id === 'dec26-s1')!;
  db.sessions = db.sessions.map((s) => {
    if (s.id === 'dec26-s1') return replayOf(s, KEY.published, { replay: 'ready' }, true);
    if (s.id === 'dec26-oh1') return replayOf(s, KEY.processing, { replay: 'processing' });
    if (s.id === 'dec26-oh2') return replayOf(s, KEY.hidden, { replay: 'ready', replayVisibility: 'hidden' });
    if (s.id === 'dec26-s2') return replayOf(s, KEY.lockedWeek, { replay: 'ready', replayVisibility: 'after_open' });
    return s;
  });
  db.sessions.push(replayOf(s1, KEY.otherCohort, { id: 'feb27-s1', cohortId: 'feb27', replay: 'ready', replayVisibility: 'published' }));
  await resetDatabase(db);
  await handle.insert(orders).values({ id: 'ord_full', plan: 'cohort', option: 'full', origin: 'payment_link', status: 'paid', name: 'Full', email: 'full@example.test', company: 'Full group', crm: 'follow_up_boss', createdAt: BOUGHT });
  await handle.insert(orders).values({ id: 'ord_ins', plan: 'membership', option: 'year_upfront', origin: 'payment_link', status: 'paid', name: 'Insider', email: 'insider@example.test', company: 'Insider group', crm: 'follow_up_boss', createdAt: BOUGHT });
  for (const id of ['ord_full', 'ord_ins']) {
    const out = await provisionOrder(id, { db: handle, log: silent, now: BOUGHT, invitesFrom: BOUGHT, invitesEnabled: false });
    if (!out.ok) throw new Error(`provisioning ${id} failed: ${out.reason}`);
  }
  await handle.update(users).set({ status: 'active' }).where(eq(users.kind, 'learner'));
  const [buyer] = await handle.select({ id: users.id }).from(users).where(eq(users.email, 'full@example.test'));
  const [insider] = await handle.select({ id: users.id }).from(users).where(eq(users.email, 'insider@example.test'));
  const minter = await build({ logger: false });
  cookies.set('buyer', await minter.signInAs(buyer!.id));
  cookies.set('insider', await minter.signInAs(insider!.id));
  cookies.set('other', await minter.signInAs(OTHER.id));
  cookies.set('staff', await minter.signInAs('st_owner'));
  await minter.close();
}

beforeAll(async () => {
  at(DEC5);
  bucket = await startFakeBucket();
  Object.assign(process.env, bucket.env);
  resetS3();
  handle = await testDatabase();
  await setUp();
}, 120_000);
afterAll(async () => {
  delete process.env.FIXED_NOW;
  for (const k of Object.keys(bucket.env)) delete process.env[k];
  resetS3();
  await bucket.close();
});
beforeEach(async () => {
  at(DEC5);
  bucket.anyKey = false;
  bucket.objects.clear();
  bucket.requests.length = 0;
  for (const k of Object.values(KEY)) bucket.put(k, VIDEO, 'video/mp4');
  Object.assign(process.env, bucket.env);
  resetS3();
  app = await build({ logger: false });
});
afterEach(async () => {
  await app?.close();
});

describe('GET /api/files/course/<key>: a session replay uploaded through Attach Replay (D-277)', () => {
  it('streams a published replay to a learner in the cohort, inline, privately cached, with Range and 206', async () => {
    const res = await get(route(KEY.published), 'buyer');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-type']).toBe('video/mp4');
    expect(res.headers['content-length']).toBe(String(VIDEO.length));
    expect(res.headers['accept-ranges']).toBe('bytes');
    expect(res.headers['cache-control']).toBe('private, max-age=300');
    const name = 'Lead-Source ROI Live Build.mp4';
    expect(res.headers['content-disposition']).toBe(`inline; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`);
    expect(res.rawPayload.equals(VIDEO)).toBe(true);

    const part = await get(route(KEY.published), 'buyer', { range: 'bytes=1024-2047' });
    expect(part.statusCode).toBe(206);
    expect(part.headers['content-range']).toBe(`bytes 1024-2047/${VIDEO.length}`);
    expect(part.headers['content-length']).toBe('1024');
    expect(part.headers['cache-control']).toBe('private, max-age=300');
    expect(part.rawPayload.equals(VIDEO.subarray(1024, 2048))).toBe(true);
    expect(bucket.requests.at(-1)).toMatchObject({ method: 'GET', key: KEY.published, range: 'bytes=1024-2047' });

    const tail = await get(route(KEY.published), 'buyer', { range: 'bytes=-16' });
    expect(tail.statusCode).toBe(206);
    expect(tail.headers['content-range']).toBe(`bytes ${VIDEO.length - 16}-${VIDEO.length - 1}/${VIDEO.length}`);
  });

  it('answers a HEAD from the bucket’s headers for a published replay', async () => {
    const res = await app.inject({ method: 'HEAD', url: route(KEY.published), headers: { cookie: cookies.get('buyer')! } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-length']).toBe(String(VIDEO.length));
    expect(res.headers['content-disposition']).toContain('inline');
  });

  it('404s an unpublished replay to the same learner: still processing, Hidden, or its week still locked', async () => {
    for (const key of [KEY.processing, KEY.hidden, KEY.lockedWeek]) {
      const res = await get(route(key), 'buyer');
      expect(res.statusCode, key).toBe(404);
      expect(res.json()).toEqual({ error: 'No such file' });
    }
    // Nothing was read from the bucket for a refusal.
    expect(bucket.requests.filter((r) => r.method === 'GET')).toEqual([]);
  });

  it('opens a locked week’s replay once staff set it Published, as the snapshot would carry its link', async () => {
    await handle.update(sessions).set({ replayVisibility: 'published' }).where(eq(sessions.id, 'dec26-s2'));
    try {
      expect((await get(route(KEY.lockedWeek), 'buyer')).statusCode).toBe(200);
    } finally {
      await handle.update(sessions).set({ replayVisibility: 'after_open' }).where(eq(sessions.id, 'dec26-s2'));
    }
    // And on its own once the week opens (After the week opens).
    at(MT('2026-12-09T14:00:00'));
    expect((await get(route(KEY.lockedWeek), 'buyer')).statusCode).toBe(200);
  });

  it('404s another cohort’s replay to a learner in this cohort, and this cohort’s to a learner of another', async () => {
    expect((await get(route(KEY.otherCohort), 'buyer')).statusCode).toBe(404);
    expect((await get(route(KEY.published), 'other')).statusCode).toBe(404);
  });

  it('404s a learner whose plan isn’t the course', async () => {
    expect((await get(route(KEY.published), 'insider')).statusCode).toBe(404);
  });

  it('404s a key no session’s replay names, to learners and staff', async () => {
    for (const who of ['buyer', 'staff']) expect((await get(route(KEY.random), who)).statusCode, who).toBe(404);
    expect(bucket.requests.filter((r) => r.method === 'GET')).toEqual([]);
  });

  it('serves staff every session’s replay: processing, Hidden, a locked week’s and another cohort’s', async () => {
    for (const key of [KEY.published, KEY.processing, KEY.hidden, KEY.lockedWeek, KEY.otherCohort]) {
      const res = await get(route(key), 'staff');
      expect(res.statusCode, key).toBe(200);
      expect(res.headers['content-disposition']).toContain('inline');
    }
  });

  it('keeps the link where it was: the learner’s snapshot carries only the published replay’s', async () => {
    const res = await get('/api/snapshot', 'buyer');
    expect(res.statusCode).toBe(200);
    const snap = res.json() as Db;
    const linked = snap.sessions.filter((s) => s.replayUrl).map((s) => s.id);
    expect(linked).toEqual(['dec26-s1']);
    // The course itself never sends a replay's link.
    const course = await get('/api/course', 'buyer');
    expect(course.body).not.toContain(KEY.published);
  });

  it('401s without a session', async () => {
    expect((await app.inject({ method: 'GET', url: route(KEY.published) })).statusCode).toBe(401);
  });
});
