// D-293: in-app announcements. A draft is invisible to learners. Publishing is a separate request, it is
// audited, and it does not send email or text. Read state is per learner and sticks.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { MOBILE_NUMBER_NOTICE, noticeReach } from '@ai/core';
import { seedProduction } from '@ai/core/seed/curriculum';
import { build } from '../src/app';
import type { App } from '../src/app';
import { auditLog, cohorts, emailLog, inappNotices, smsMessages, users } from '../src/db/schema';
import { resetDatabase, testDatabase } from './helpers';

const NOW = Date.parse('2026-12-08T18:00:00Z');
const setNow = (ms: number) => void (process.env.FIXED_NOW = new Date(ms).toISOString());
const JSON_HDR = { 'content-type': 'application/json' };

let app: App;
let owner = '';
let editor = '';
let inside = '';
let outside = '';
let cohortA = '';

const draft = {
  title: 'Office Hours Moved',
  body: 'Friday is now Thursday.',
  senderName: 'Connor Leiva',
  ctaLabel: 'Open Schedule',
  ctaHref: '/learn/schedule',
  audience: 'cohort' as const,
  cohortId: '',
};

beforeAll(async () => {
  setNow(NOW);
  await testDatabase();
  app = await build({ logger: false });
});
afterAll(async () => {
  delete process.env.FIXED_NOW;
  await app?.close();
});
beforeEach(async () => {
  setNow(NOW);
  await resetDatabase(seedProduction({ owner: { name: 'Connor Leiva', email: 'connor@amplifiedimpact.io' } }));
  const db = await testDatabase();
  const [cohort] = await db.select({ id: cohorts.id }).from(cohorts).limit(1);
  cohortA = cohort!.id;
  await db.insert(cohorts).values({ id: 'cohort_b', name: 'Cohort B', start: NOW, end: NOW + 86_400_000, status: 'live', capacity: 20, cadence: 'weekly' });
  await db.insert(users).values([
    { id: 'u-in', email: 'in@example.com', name: 'In Cohort', kind: 'learner', tier: 'agent', role: 'Agent', cohortId: cohortA, status: 'active', joined: NOW, seq: 1 },
    { id: 'u-out', email: 'out@example.com', name: 'Other Cohort', kind: 'learner', tier: 'agent', role: 'Agent', cohortId: 'cohort_b', status: 'active', joined: NOW, seq: 2 },
    { id: 'u-test', email: 'accelerator-test@amplifiedimpact.io', name: 'Accelerator Test', kind: 'learner', tier: 'agent', role: 'Agent', cohortId: cohortA, status: 'active', joined: NOW, isTest: true, seq: 3 },
    { id: 'st_editor', email: 'editor@example.com', name: 'Eden Editor', kind: 'staff', staffRole: 'Content Editor', seq: 4 },
  ]);
  await db.insert(inappNotices).values({ ...MOBILE_NUMBER_NOTICE });
  owner = await app.signInAs('st_owner');
  editor = await app.signInAs('st_editor');
  inside = await app.signInAs('u-in');
  outside = await app.signInAs('u-out');
});

const post = (cookie: string, url: string, payload: object) =>
  app.inject({ method: 'POST', url, headers: { cookie, ...JSON_HDR }, payload });
const put = (cookie: string, url: string, payload: object) =>
  app.inject({ method: 'PUT', url, headers: { cookie, ...JSON_HDR }, payload });

describe('the migration seeds a draft and does not publish it', () => {
  it('inserts the mobile-number announcement as a draft and has no update', () => {
    const sql = readFileSync(new URL('../drizzle/0059_inapp_notices.sql', import.meta.url), 'utf8');
    const values = sql.slice(sql.indexOf('VALUES'));
    expect(values).toContain(`'${MOBILE_NUMBER_NOTICE.title}'`);
    expect(values).toContain(MOBILE_NUMBER_NOTICE.body);
    expect(values).toContain("'Connor Leiva'");
    expect(values).toContain("'/learn/account'");
    expect(values).toContain("'draft'");
    expect(values).not.toContain("'published'");
    expect(sql).toContain('ON CONFLICT ("id") DO NOTHING');
    expect(sql.toLowerCase()).not.toMatch(/\bupdate\b/);
  });

  it('the seeded row is unpublished, so no learner sees it', async () => {
    const db = await testDatabase();
    const [row] = await db.select().from(inappNotices).where(eq(inappNotices.id, MOBILE_NUMBER_NOTICE.id));
    expect(row).toMatchObject({ status: 'draft', publishedAt: null, senderName: 'Connor Leiva', ctaHref: '/learn/account' });
    const res = await app.inject({ method: 'GET', url: '/api/me/notices', headers: { cookie: inside } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ notices: [] });
  });
});

describe('staff compose, preview is client-side, and publish is separate', () => {
  it('a role without announce cannot list or publish', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/notices', headers: { cookie: editor } })).statusCode).toBe(403);
    expect((await post(editor, '/api/admin/notices/notice_add_mobile/publish', {})).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/me/notices', headers: { cookie: inside } })).json()).toEqual({ notices: [] });
  });

  it('saves a draft, refuses to edit it into an outside link, and publishes only on the publish request', async () => {
    const db = await testDatabase();
    const beforeEmail = (await db.select().from(emailLog)).length;
    const beforeSms = (await db.select().from(smsMessages)).length;
    const people = await db.select({ status: users.status, cohortId: users.cohortId, test: users.isTest, kind: users.kind }).from(users);
    const learners = people.filter((p) => p.kind === 'learner').map((p) => ({ status: p.status ?? '', cohortId: p.cohortId, test: p.test }));

    const created = await post(owner, '/api/admin/notices', { ...draft, cohortId: cohortA });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;
    expect(created.json()).toMatchObject({ status: 'draft', publishedAt: null, audience: 'cohort', cohortId: cohortA, reach: noticeReach(learners, 'cohort', cohortA) });
    expect((await app.inject({ method: 'GET', url: '/api/me/notices', headers: { cookie: inside } })).json()).toEqual({ notices: [] });

    const bad = await put(owner, `/api/admin/notices/${id}`, { ...draft, cohortId: cohortA, ctaHref: 'https://example.com/phish' });
    expect(bad.statusCode).toBe(422);

    const published = await post(owner, `/api/admin/notices/${id}/publish`, {});
    expect(published.statusCode).toBe(200);
    expect(published.json()).toMatchObject({ status: 'published', publishedAt: NOW });
    expect((await post(owner, `/api/admin/notices/${id}/publish`, {})).statusCode).toBe(409);
    expect((await put(owner, `/api/admin/notices/${id}`, { ...draft, cohortId: cohortA })).statusCode).toBe(409);

    const seen = await app.inject({ method: 'GET', url: '/api/me/notices', headers: { cookie: inside } });
    expect(seen.json().notices).toEqual([
      expect.objectContaining({ id, title: 'Office Hours Moved', senderName: 'Connor Leiva', ctaHref: '/learn/schedule', read: false, bannerDismissed: false }),
    ]);
    expect((await app.inject({ method: 'GET', url: '/api/me/notices', headers: { cookie: outside } })).json()).toEqual({ notices: [] });
    const testLearner = await app.signInAs('u-test');
    expect((await app.inject({ method: 'GET', url: '/api/me/notices', headers: { cookie: testLearner } })).json().notices).toHaveLength(1);

    const audits = await db.select().from(auditLog).where(eq(auditLog.action, 'announce.publish'));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ outcome: 'ok', targetType: 'inapp_notice', targetId: id, targetLabel: 'Office Hours Moved' });
    expect(await db.select().from(emailLog)).toHaveLength(beforeEmail);
    expect(await db.select().from(smsMessages)).toHaveLength(beforeSms);
  });

  it('an announcement for all learners reaches both cohorts, and the count leaves out the test account', async () => {
    const db = await testDatabase();
    const people = await db.select({ status: users.status, cohortId: users.cohortId, test: users.isTest, kind: users.kind }).from(users);
    const learners = people.filter((p) => p.kind === 'learner').map((p) => ({ status: p.status ?? '', cohortId: p.cohortId, test: p.test }));
    const created = await post(owner, '/api/admin/notices', { ...draft, audience: 'all', cohortId: null, title: 'For Everyone' });
    expect(created.json().reach).toBe(noticeReach(learners, 'all', null));
    expect(noticeReach(learners, 'all', null)).toBe(learners.filter((p) => p.status === 'active' && !p.test).length);
    await post(owner, `/api/admin/notices/${created.json().id}/publish`, {});
    expect((await app.inject({ method: 'GET', url: '/api/me/notices', headers: { cookie: outside } })).json().notices).toHaveLength(1);
    const testLearner = await app.signInAs('u-test');
    expect((await app.inject({ method: 'GET', url: '/api/me/notices', headers: { cookie: testLearner } })).json().notices).toHaveLength(1);
  });

  it('marking read sticks, and dismissing the banner does not mark it read', async () => {
    const created = await post(owner, '/api/admin/notices', { ...draft, audience: 'all', cohortId: null });
    const id = created.json().id as string;
    await post(owner, `/api/admin/notices/${id}/publish`, {});
    const read = await post(inside, `/api/me/notices/${id}/read`, {});
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({ read: true, readAt: NOW });
    setNow(NOW + 5000);
    const again = await post(inside, `/api/me/notices/${id}/read`, {});
    expect(again.json().readAt).toBe(NOW);
    const other = await app.inject({ method: 'GET', url: '/api/me/notices', headers: { cookie: outside } });
    expect(other.json().notices[0]).toMatchObject({ read: false, bannerDismissed: false });

    const dismissed = await post(outside, `/api/me/notices/${id}/dismiss`, {});
    expect(dismissed.json()).toMatchObject({ read: false, bannerDismissed: true });
    expect((await app.inject({ method: 'GET', url: '/api/me/notices', headers: { cookie: outside } })).json().notices[0]).toMatchObject({ read: false, bannerDismissed: true });
    expect((await post(inside, '/api/me/notices/notice_add_mobile/read', {})).statusCode).toBe(404);
  });

  it('Mark as Unread (D-294) clears one learner’s read time, keeps the banner’s dismissal, and writes nothing else', async () => {
    const created = await post(owner, '/api/admin/notices', { ...draft, audience: 'all', cohortId: null });
    const id = created.json().id as string;
    await post(owner, `/api/admin/notices/${id}/publish`, {});
    const mine = async (cookie: string) => (await app.inject({ method: 'GET', url: '/api/me/notices', headers: { cookie } })).json().notices[0];
    await post(inside, `/api/me/notices/${id}/dismiss`, {});
    await post(inside, `/api/me/notices/${id}/read`, {});
    await post(outside, `/api/me/notices/${id}/read`, {});
    const db = await testDatabase();
    const audited = (await db.select().from(auditLog)).length;

    const unread = await post(inside, `/api/me/notices/${id}/unread`, {});
    expect(unread.statusCode).toBe(200);
    expect(unread.json()).toMatchObject({ id, read: false, readAt: null, bannerDismissed: true });
    expect(await mine(inside)).toMatchObject({ read: false, bannerDismissed: true });
    // Another learner's read state is their own.
    expect(await mine(outside)).toMatchObject({ read: true });
    // Unread before it was ever read is the same answer, and reading it again stamps the new time.
    expect((await post(inside, `/api/me/notices/${id}/unread`, {})).json()).toMatchObject({ read: false, readAt: null });
    setNow(NOW + 9000);
    expect((await post(inside, `/api/me/notices/${id}/read`, {})).json()).toMatchObject({ read: true, readAt: NOW + 9000 });
    // A learner's read state is not an audited staff action: the log is as it was.
    expect((await db.select().from(auditLog)).length).toBe(audited);

    // A draft, another cohort's announcement and staff are refused, as for read.
    expect((await post(inside, '/api/me/notices/notice_add_mobile/unread', {})).statusCode).toBe(404);
    expect((await post(owner, `/api/me/notices/${id}/unread`, {})).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: `/api/me/notices/${id}/unread`, headers: JSON_HDR, payload: {} })).statusCode).toBe(401);
  });
});
