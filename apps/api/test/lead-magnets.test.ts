// D-291: Revenue › Lead Magnets against a real Postgres. The free-skill pages' visit beacon (first touch kept, a reload
// not counted twice, nothing personal stored), the opt-ins' first touch (from the browser, the script's tags or the
// Referer), a learner's first touch, and `GET /api/console/lead-magnets`: the last 30 days in CT by default, real
// counts, every test account left out, and nothing written by a read; Sample Data only while seed rows are held, and the
// seed's guards. Who may read it is `console-authz.test.ts`'s matrix.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asc, count, eq } from 'drizzle-orm';
import { seedProduction } from '@ai/core/seed/curriculum';
import type { LeadMagnetsReport } from '@ai/core/lead-magnets';
import { build } from '../src/app';
import type { App } from '../src/app';
import { SEED_VISITOR_PREFIX, isSeedVisitorId, isVisitorId } from '@ai/core/lead-attribution';
import { holdsSeedRows } from '../src/console/lead-magnets';
import { ai101Waitlist, auditLog, ghlLogins, leadVisitors, leadVisits, orders, skillOpensDaily, skillPurchases, userFirstTouch, users } from '../src/db/schema';
import { LeadMagnetSeedRefused, leadMagnetSeedRows, seedLeadMagnets } from '../src/db/seed-lead-magnets';
import { enqueueLogins } from '../src/jobs/ghl-logins';
import { claimDueSkillPurchases } from '../src/jobs/ghl-skills';
import { claimDueRows } from '../src/jobs/ghl-sync';
import { recordVisit } from '../src/routes/lead-magnets';
import { resetDatabase, testDatabase } from './helpers';

// Sunday, December 6, 2026, 10:00 AM CT.
const NOW = Date.parse('2026-12-06T16:00:00Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const VISIT = '/api/lead-magnets/visit';
const REPORT = '/api/console/lead-magnets';
const VID_A = 'a'.repeat(32);
const VID_B = 'b'.repeat(32);
const VID_T = 'c'.repeat(32);
const DM = { utmSource: 'instagram', utmMedium: 'dm', utmCampaign: 'free-ai-brain-setup', utmContent: 'brain' };

let app: App;

const visit = (payload: Record<string, unknown>, headers: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url: VISIT, headers: { 'content-type': 'application/json', host: 'www.example.test', ...headers }, payload });

const optIn = (slug: string, payload: Record<string, unknown>, headers: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url: `/api/${slug}`, headers: { 'content-type': 'application/json', host: 'www.example.test', ...headers }, payload });

const read = async (query = ''): Promise<LeadMagnetsReport> => {
  const res = await app.inject({ method: 'GET', url: `${REPORT}${query}`, headers: { cookie: await app.signInAs('st_owner') } });
  expect(res.statusCode).toBe(200);
  expect(res.headers['cache-control']).toBe('private, no-store');
  return res.json() as LeadMagnetsReport;
};

const learner = (id: string, email: string, isTest = false) => ({ id, email, name: id, kind: 'learner' as const, tier: 'agent' as const, role: 'Agent', status: 'active' as const, joined: NOW - 60 * DAY, seq: 900, isTest });

beforeAll(async () => {
  process.env.FIXED_NOW = new Date(NOW).toISOString();
  await testDatabase();
  app = await build({ logger: false });
});
afterAll(async () => {
  delete process.env.FIXED_NOW;
  await app?.close();
});
beforeEach(async () => {
  await resetDatabase(seedProduction({ owner: { name: 'Connor Leiva', email: 'connor@amplifiedimpact.io' } }));
});

describe('POST /api/lead-magnets/visit (D-291)', () => {
  it('records the browser’s first touch and the visit, with cleaned tags, the referring host only, and nothing personal', async () => {
    const res = await visit({
      vid: VID_A,
      page: 'ai-brain-setup',
      utmSource: 'Instagram',
      utmMedium: 'DM',
      utmCampaign: 'Free AI Brain Setup',
      utmContent: 'brain',
      src: 'ig',
      ref: 'https://l.instagram.com/?u=https%3A%2F%2Fwww.example.test%2Fai-brain-setup&e=secret',
    });
    expect(res.statusCode).toBe(204);
    const db = await testDatabase();
    const [visitor] = await db.select().from(leadVisitors);
    expect(visitor).toEqual({
      id: VID_A,
      firstSeenAt: NOW,
      lastSeenAt: NOW,
      firstPage: 'ai-brain-setup',
      firstUtmSource: 'instagram',
      firstUtmMedium: 'dm',
      firstUtmCampaign: 'free-ai-brain-setup',
      firstUtmContent: 'brain',
      firstSrc: 'ig',
      firstReferrer: 'l.instagram.com',
      userId: null,
      linkedAt: null,
    });
    const [row] = await db.select().from(leadVisits);
    expect(row).toMatchObject({ at: NOW, day: '2026-12-06', visitorId: VID_A, page: 'ai-brain-setup', ...DM, src: 'ig', referrer: 'l.instagram.com' });
  });

  it('keeps the first touch, moves only the last visit, and counts a reload within 30 minutes once', async () => {
    const db = await testDatabase();
    const tags = { ...DM };
    expect(await recordVisit(db, { vid: VID_A, page: 'perfect-week', tags, src: null, referrer: null }, NOW)).toEqual({ recorded: true });
    // A reload, then another link's tags 10 minutes later: the same visit.
    const other = { utmSource: 'facebook', utmMedium: 'post', utmCampaign: null, utmContent: null };
    expect(await recordVisit(db, { vid: VID_A, page: 'perfect-week', tags: other, src: null, referrer: null }, NOW + 10 * 60_000)).toEqual({ recorded: false });
    // Another page, and the same page after the window: each a visit.
    expect(await recordVisit(db, { vid: VID_A, page: 'voice-profile', tags: other, src: null, referrer: null }, NOW + 11 * 60_000)).toEqual({ recorded: true });
    expect(await recordVisit(db, { vid: VID_A, page: 'perfect-week', tags: other, src: null, referrer: null }, NOW + 31 * 60_000)).toEqual({ recorded: true });
    const [visitor] = await db.select().from(leadVisitors);
    expect(visitor).toMatchObject({ firstSeenAt: NOW, lastSeenAt: NOW + 31 * 60_000, firstPage: 'perfect-week', firstUtmSource: 'instagram', firstUtmCampaign: 'free-ai-brain-setup' });
    const rows = await db.select().from(leadVisits).orderBy(asc(leadVisits.at));
    expect(rows.map((r) => [r.page, r.utmSource])).toEqual([
      ['perfect-week', 'instagram'],
      ['voice-profile', 'facebook'],
      ['perfect-week', 'facebook'],
    ]);
    // Through the route too: the same instant twice is one visit.
    expect((await visit({ vid: VID_B, page: 'ai-brain-tuneup' })).statusCode).toBe(204);
    expect((await visit({ vid: VID_B, page: 'ai-brain-tuneup' })).statusCode).toBe(204);
    expect((await db.select({ n: count() }).from(leadVisits).where(eq(leadVisits.visitorId, VID_B)))[0]?.n).toBe(1);
  });

  it('drops a referrer that is this same site', async () => {
    expect((await visit({ vid: VID_A, page: 'ai-brain-setup', ref: 'https://www.example.test/library' })).statusCode).toBe(204);
    const [visitor] = await (await testDatabase()).select().from(leadVisitors);
    expect(visitor?.firstReferrer).toBeNull();
  });

  it('refuses a body with no browser id or another page, another origin and a form post, and stores nothing', async () => {
    for (const payload of [{ page: 'ai-brain-setup' }, { vid: 'someone@example.com', page: 'ai-brain-setup' }, { vid: VID_A, page: 'ai101' }, { vid: VID_A }]) {
      expect((await visit(payload)).statusCode, JSON.stringify(payload)).toBe(400);
    }
    expect((await visit({ vid: VID_A, page: 'ai-brain-setup' }, { origin: 'https://evil.example' })).statusCode).toBe(403);
    expect(
      (await app.inject({ method: 'POST', url: VISIT, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: `vid=${VID_A}&page=ai-brain-setup` })).statusCode,
    ).toBe(415);
    const db = await testDatabase();
    expect((await db.select({ n: count() }).from(leadVisitors))[0]?.n).toBe(0);
    expect((await db.select({ n: count() }).from(leadVisits))[0]?.n).toBe(0);
  });

  it('never reaches GoHighLevel or ManyChat: the attribution and report code imports neither', () => {
    for (const file of ['../src/routes/lead-magnets.ts', '../src/console/lead-magnets.ts']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(source, file).not.toMatch(/from '[^']*(ghl|gohighlevel|manychat)[^']*'/i);
      expect(source, file).not.toMatch(/fetch\(/);
    }
  });
});

describe('the opt-ins’ first touch (D-291)', () => {
  it('takes the browser’s first tags when that browser is on record, over the tags the page sent', async () => {
    expect((await visit({ vid: VID_A, page: 'ai-brain-setup', ...DM })).statusCode).toBe(204);
    const res = await optIn('ai-brain-setup', { firstName: 'Pat', email: 'Pat@Example.com', vid: VID_A, utmSource: 'facebook', utmMedium: 'post' });
    expect(res.statusCode).toBe(201);
    const [row] = await (await testDatabase()).select().from(ai101Waitlist);
    expect(row).toMatchObject({ email: 'pat@example.com', source: 'ai-brain-setup', visitorId: VID_A, ...DM, ghlSyncedAt: null, ghlContactId: null });
  });

  it('takes the page’s tags when the browser is not on record, and keeps no unknown browser id', async () => {
    await optIn('perfect-week', { firstName: 'Pat', email: 'pat@example.com', vid: VID_B, utmSource: 'Instagram', utmMedium: 'dm', utmCampaign: 'free-perfect-week' });
    const [row] = await (await testDatabase()).select().from(ai101Waitlist);
    expect(row).toMatchObject({ visitorId: null, utmSource: 'instagram', utmMedium: 'dm', utmCampaign: 'free-perfect-week', utmContent: null });
  });

  it('takes the tags in the Referer of a form sent with no script, from this same site only', async () => {
    const form = (referer: string, email: string) =>
      app.inject({
        method: 'POST',
        url: '/api/voice-profile',
        headers: { 'content-type': 'application/x-www-form-urlencoded', host: 'www.example.test', referer },
        payload: `firstName=Pat&email=${encodeURIComponent(email)}`,
      });
    expect((await form('https://www.example.test/voice-profile?src=ig&utm_source=instagram&utm_medium=dm&utm_campaign=free-voice-profile&utm_content=voice', 'pat@example.com')).statusCode).toBe(303);
    expect((await form('https://evil.example/voice-profile?utm_source=spoofed', 'kim@example.com')).statusCode).toBe(303);
    const rows = await (await testDatabase()).select().from(ai101Waitlist).orderBy(asc(ai101Waitlist.email));
    expect(rows.map((r) => [r.email, r.utmSource, r.utmMedium, r.utmCampaign, r.utmContent])).toEqual([
      ['kim@example.com', null, null, null, null],
      ['pat@example.com', 'instagram', 'dm', 'free-voice-profile', 'voice'],
    ]);
  });

  it('keeps the first opt-in’s first touch when the same address opts in again', async () => {
    await optIn('ai-brain-setup', { firstName: 'Pat', email: 'pat@example.com', ...DM });
    await optIn('ai-brain-setup', { firstName: 'Pat', email: 'pat@example.com', utmSource: 'facebook' });
    const rows = await (await testDatabase()).select().from(ai101Waitlist);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject(DM);
  });

  it('records nothing for a form that is not one of the five', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/ai101/waitlist',
      headers: { 'content-type': 'application/json', host: 'www.example.test', referer: 'https://www.example.test/ai101?utm_source=instagram' },
      payload: { firstName: 'Pat', email: 'pat@example.com', vid: VID_A, ...DM },
    });
    expect(res.statusCode).toBe(201);
    const [row] = await (await testDatabase()).select().from(ai101Waitlist);
    expect(row).toMatchObject({ visitorId: null, utmSource: null, utmMedium: null, utmCampaign: null, utmContent: null });
  });
});

describe('a learner’s first touch (D-291)', () => {
  it('is copied at sign-in from the earliest attributed opt-in, once, and links the learner’s browsers', async () => {
    const db = await testDatabase();
    await visit({ vid: VID_A, page: 'ai-brain-setup', ...DM });
    await optIn('ai-brain-setup', { firstName: 'Pat', email: 'pat@example.com', vid: VID_A });
    await db.insert(users).values(learner('u-pat', 'Pat@example.com'));
    await app.signInAs('u-pat');
    const [touch] = await db.select().from(userFirstTouch);
    expect(touch).toMatchObject({ userId: 'u-pat', visitorId: VID_A, page: 'ai-brain-setup', ...DM, firstSeenAt: NOW, recordedAt: NOW });
    expect((await db.select().from(leadVisitors))[0]).toMatchObject({ userId: 'u-pat', linkedAt: NOW });
    // A later opt-in with other tags, and another sign-in: the first touch stays.
    await optIn('perfect-week', { firstName: 'Pat', email: 'pat@example.com', utmSource: 'facebook' });
    await app.signInAs('u-pat');
    const touches = await db.select().from(userFirstTouch);
    expect(touches).toHaveLength(1);
    expect(touches[0]).toMatchObject({ page: 'ai-brain-setup', utmSource: 'instagram' });
  });

  it('is recorded at the opt-in when the address is already a learner’s', async () => {
    const db = await testDatabase();
    await db.insert(users).values(learner('u-kim', 'kim@example.com'));
    await optIn('inbox-meeting-follow-through', { firstName: 'Kim', email: 'kim@example.com', ...DM });
    expect(await db.select().from(userFirstTouch)).toEqual([expect.objectContaining({ userId: 'u-kim', page: 'inbox-meeting-follow-through', ...DM, visitorId: null })]);
  });

  it('is not recorded for an opt-in with no first touch, and never stops a sign-in', async () => {
    const db = await testDatabase();
    await optIn('perfect-week', { firstName: 'Lee', email: 'lee@example.com' });
    await db.insert(users).values(learner('u-lee', 'lee@example.com'));
    await expect(app.signInAs('u-lee')).resolves.toMatch(/=/);
    await expect(app.signInAs('no-such-user')).resolves.toMatch(/=/);
    expect(await db.select().from(userFirstTouch)).toEqual([]);
  });
});

describe('GET /api/console/lead-magnets (D-291)', () => {
  it('defaults to the last 30 days in the program zone (CT), lists the five skills and every day, and reads zeros honestly', async () => {
    const report = await read();
    expect(report).toMatchObject({ days: 30, from: '2026-11-07', to: '2026-12-06', asOf: NOW, sample: false });
    expect(report.daily).toHaveLength(30);
    expect(report.skills.map((s) => s.page)).toEqual(['ai-brain-setup', 'voice-profile', 'ai-brain-tuneup', 'perfect-week', 'inbox-meeting-follow-through']);
    expect(report.totals).toEqual({ visits: 0, visitors: 0, signups: 0, opened: 0, purchases: 0, revenueCents: 0, people: 0 });
    expect(report.health).toMatchObject({ trackingSince: null, lastVisitAt: null, lastSignupAt: null, testSignups: 0, testVisits: 0 });
    expect(report).toMatchObject({ source: null, sourceOptions: [], tracking: { links: 0, fullyTagged: 0, issues: [] } });
    expect((await read('?days=7')).daily.map((d) => d.day)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  });

  it('refuses a range that is not 7, 30 or 90 days', async () => {
    const res = await app.inject({ method: 'GET', url: `${REPORT}?days=14`, headers: { cookie: await app.signInAs('st_owner') } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ code: 'invalid_query', error: 'That range isn’t valid.' });
  });

  it('refuses a source that is not one as stored, and never guesses', async () => {
    for (const source of ['Instagram', 'insta%20gram', '%27%3B%20drop%20table%20users']) {
      const res = await app.inject({ method: 'GET', url: `${REPORT}?source=${source}`, headers: { cookie: await app.signInAs('st_owner') } });
      expect(res.statusCode, source).toBe(400);
      expect(res.json()).toEqual({ code: 'invalid_query', error: 'That source isn’t valid.' });
    }
  });

  it('counts visits, opt-ins, opens and purchases from our own records, and leaves out every test account', async () => {
    const db = await testDatabase();
    await db.insert(users).values([learner('u-pat', 'pat@example.com'), learner('u-kim', 'kim@example.com'), learner('u-test', 'qa@example.com', true)]);
    // Visits: Pat's browser twice (two pages) with DM tags, an untagged browser, and the test account's browser.
    const at = (d: number) => NOW - d * DAY;
    await recordVisit(db, { vid: VID_A, page: 'ai-brain-setup', tags: DM, src: 'ig', referrer: null }, at(3));
    await recordVisit(db, { vid: VID_A, page: 'perfect-week', tags: DM, src: 'ig', referrer: null }, at(2));
    await recordVisit(db, { vid: VID_B, page: 'ai-brain-setup', tags: { utmSource: null, utmMedium: null, utmCampaign: null, utmContent: null }, src: null, referrer: null }, at(1));
    await recordVisit(db, { vid: VID_T, page: 'ai-brain-setup', tags: DM, src: null, referrer: null }, at(1));
    // One visit outside the range.
    await recordVisit(db, { vid: VID_B, page: 'ai-brain-setup', tags: DM, src: null, referrer: null }, at(45));
    // Opt-ins: Pat (from browser A, then opened the setup and bought a skill), Kim (no tags, paid an order BEFORE
    // opting in, so not a purchase after it), Lee (Sounds Like You), and the test account (from browser T).
    const wl = (id: string, email: string, source: string, createdAt: number, over: Record<string, unknown> = {}) => ({
      id,
      firstName: id,
      email,
      source,
      createdAt,
      termsVersion: '2026-12-05',
      ...over,
    });
    await db.insert(ai101Waitlist).values([
      wl('wl1', 'pat@example.com', 'ai-brain-setup', at(3) + HOUR, { visitorId: VID_A, ...DM }),
      wl('wl2', 'pat@example.com', 'perfect-week', at(2) + HOUR, { visitorId: VID_A, ...DM }),
      wl('wl3', 'kim@example.com', 'ai-brain-setup', at(1)),
      wl('wl4', 'lee@example.com', 'voice-profile', at(1), { utmSource: 'instagram', utmMedium: 'story' }),
      wl('wl5', 'qa@example.com', 'ai-brain-setup', at(1), { visitorId: VID_T, ...DM }),
      // Outside the range, and another form: neither counted.
      wl('wl6', 'old@example.com', 'ai-brain-setup', at(40)),
      wl('wl7', 'pat@example.com', 'expcon-2026-ai101', at(1)),
    ]);
    await db.insert(skillOpensDaily).values([
      { day: '2026-12-04', userId: 'u-pat', skillId: 'ai-brain-setup', count: 2 },
      { day: '2026-12-05', userId: 'u-test', skillId: 'ai-brain-setup', count: 1 },
    ]);
    await db.insert(skillPurchases).values([
      { id: 'skp1', userId: 'u-pat', skillId: 'team-pnl-review', stripeSessionId: 'cs_lm_1', amount: 3700, purchasedAt: at(1) },
      { id: 'skp2', userId: 'u-test', skillId: 'team-pnl-review', stripeSessionId: 'cs_lm_2', amount: 3700, purchasedAt: at(1) + HOUR },
    ]);
    await db.insert(orders).values([
      { id: 'ord_kim', plan: 'cohort', option: 'full', origin: 'payment_link', status: 'paid', email: 'kim@example.com', paidAt: at(5), amountTotal: 750000, createdAt: at(5) },
      { id: 'ord_comp', plan: 'cohort', option: 'full', origin: 'comp', status: 'paid', email: 'lee@example.com', paidAt: NOW - HOUR, amountTotal: 0, createdAt: NOW - HOUR },
      // Pat's two-pay after opting in, both payments made: Revenue counts it twice over, and so does this page. Pat's
      // checkout still open is not a payment.
      { id: 'ord_pat', plan: 'cohort', option: 'two_pay', origin: 'offer', status: 'paid', email: 'Pat@Example.com', paidAt: at(1), amountTotal: 50000, paymentsMade: 2, createdAt: at(1) },
      { id: 'ord_pat_open', plan: 'cohort', option: 'full', origin: 'offer', status: 'pending', email: 'pat@example.com', amountTotal: 99900, createdAt: at(1) },
    ]);
    // The test account's browser is linked to it at sign-in, which is also what a learner's sign-in does.
    await app.signInAs('u-test');

    const before = await Promise.all([db.select({ n: count() }).from(leadVisits), db.select({ n: count() }).from(userFirstTouch), db.select({ n: count() }).from(auditLog)]);
    const report = await read();
    // Pat's $37 skill and both of the two-pay's $500 payments, once, though Pat opted in twice.
    expect(report.totals).toEqual({ visits: 3, visitors: 2, signups: 4, people: 3, opened: 2, purchases: 1, revenueCents: 103_700 });
    const skill = (page: string) => report.skills.find((s) => s.page === page);
    expect(skill('ai-brain-setup')).toMatchObject({ visits: 2, visitors: 2, signups: 2, opened: 1, purchases: 1, revenueCents: 103_700 });
    expect(skill('perfect-week')).toMatchObject({ visits: 1, visitors: 1, signups: 1, opened: 0, purchases: 1, revenueCents: 103_700 });
    expect(skill('voice-profile')).toMatchObject({ visits: 0, signups: 1, opened: 1, purchases: 0 });
    expect(report.daily.find((d) => d.day === '2026-12-03')).toEqual({ day: '2026-12-03', visits: 1, signups: 1 });
    expect(report.daily.find((d) => d.day === '2026-12-05')).toEqual({ day: '2026-12-05', visits: 1, signups: 2 });
    expect(report.sources).toEqual([
      { ...DM, visits: 2, visitors: 1, signups: 2, opened: 1, purchases: 1, revenueCents: 103_700 },
      { utmSource: null, utmMedium: null, utmCampaign: null, utmContent: null, visits: 1, visitors: 1, signups: 1, opened: 0, purchases: 0, revenueCents: 0 },
      { utmSource: 'instagram', utmMedium: 'story', utmCampaign: null, utmContent: null, visits: 0, visitors: 0, signups: 1, opened: 1, purchases: 0, revenueCents: 0 },
    ]);
    // Tracking Health's links: two fully tagged, and the untagged one named by its page, with no referrer or src.
    expect(report.tracking).toEqual({
      links: 3,
      fullyTagged: 2,
      issues: [{ page: 'ai-brain-setup', title: 'AI Brain Setup', utmSource: null, utmMedium: null, utmCampaign: null, referrer: null, src: null, visits: 1, missing: ['utm_source', 'utm_medium', 'utm_campaign'] }],
    });
    // The filter's choices, busiest first over visits and opt-ins, test accounts left out.
    expect(report.sourceOptions).toEqual(['instagram', '(direct)']);
    // One source: visits by their own tag, opt-ins by their first touch, and the same choices.
    const ig = await read('?source=instagram');
    expect(ig).toMatchObject({ source: 'instagram', sourceOptions: ['instagram', '(direct)'] });
    expect(ig.totals).toEqual({ visits: 2, visitors: 1, signups: 3, people: 2, opened: 2, purchases: 1, revenueCents: 103_700 });
    expect(ig.sources.every((r) => r.utmSource === 'instagram')).toBe(true);
    expect(ig.tracking).toMatchObject({ links: 2, fullyTagged: 2, issues: [] });
    const direct = await read('?source=%28direct%29');
    expect(direct.totals).toEqual({ visits: 1, visitors: 1, signups: 1, people: 1, opened: 0, purchases: 0, revenueCents: 0 });
    expect((await read('?source=facebook')).totals).toMatchObject({ visits: 0, signups: 0 });
    expect(report.health).toMatchObject({
      trackingSince: NOW - 45 * DAY,
      lastVisitAt: NOW - DAY,
      lastSignupAt: NOW - DAY,
      visitsTagged: 2,
      signupsLinked: 2,
      signupsTagged: 3,
      testSignups: 1,
      testVisits: 1,
    });
    // No name or address in the answer.
    expect(JSON.stringify(report)).not.toMatch(/@|\bpat\b|\bkim\b|\blee\b/i);
    // A read writes nothing (the guard's own audit row aside, which is for refusals only).
    const after = await Promise.all([db.select({ n: count() }).from(leadVisits), db.select({ n: count() }).from(userFirstTouch), db.select({ n: count() }).from(auditLog)]);
    expect(after).toEqual(before);
  });
});

describe('Sample Data (D-291)', () => {
  const seededCounts = (now: number) => {
    const rows = leadMagnetSeedRows(now);
    const real = (vid: string | null | undefined) => vid !== `${SEED_VISITOR_PREFIX}test`;
    const fromMs = Date.parse('2026-11-07T06:00:00Z');
    return {
      visits: rows.visits.filter((v) => real(v.visitorId) && v.at >= fromMs).length,
      signups: rows.signups.filter((w) => real(w.visitorId) && w.createdAt >= fromMs).length,
    };
  };

  it('stays off for real rows, and comes on while the database holds the seed’s, whose figures count like any other', async () => {
    const db = await testDatabase();
    await recordVisit(db, { vid: VID_A, page: 'ai-brain-setup', tags: DM, src: 'ig', referrer: null }, NOW - DAY);
    expect((await read()).sample).toBe(false);
    await db.delete(leadVisits);
    await db.delete(leadVisitors);

    const wrote = await seedLeadMagnets(db, NOW, { NODE_ENV: 'test' });
    expect(wrote.visits).toBeGreaterThan(1000);
    expect(wrote.signups).toBeGreaterThan(200);
    expect(await holdsSeedRows(db)).toBe(true);
    const report = await read();
    expect(report.sample).toBe(true);
    // Every browser id it wrote is a seed one, which no browser can send; no `lead_visitors` row.
    const ids = await db.selectDistinct({ id: leadVisits.visitorId }).from(leadVisits);
    expect(ids.every((r) => isSeedVisitorId(r.id) && !isVisitorId(r.id))).toBe(true);
    expect((await db.select({ n: count() }).from(leadVisitors))[0]?.n).toBe(0);
    // Counted like any other row: the last 30 days in CT, the test account left out (its 4 visits and 1 opt-in).
    const expected = seededCounts(NOW);
    expect(report.totals.visits).toBe(expected.visits);
    expect(report.totals.signups).toBe(expected.signups);
    expect(report.totals.opened).toBeGreaterThan(0);
    expect(report.totals.purchases).toBeGreaterThan(0);
    expect(report.health).toMatchObject({ testVisits: 4, testSignups: 1 });
    // Whatever the range or source, while any seed row is held.
    expect((await read('?days=7&source=instagram')).sample).toBe(true);
    expect((await read('?days=90&source=%28direct%29')).sample).toBe(true);
    // The same rows every run.
    expect(leadMagnetSeedRows(NOW)).toEqual(leadMagnetSeedRows(NOW));
  });

  it('never stores a seed browser id from the beacon or an opt-in, so real traffic never turns it on', async () => {
    expect((await visit({ vid: 'seed-00001', page: 'ai-brain-setup', ...DM })).statusCode).toBe(400);
    expect((await optIn('ai-brain-setup', { firstName: 'Pat', email: 'pat@example.com', vid: 'seed-00001', ...DM })).statusCode).toBe(201);
    const db = await testDatabase();
    expect((await db.select({ n: count() }).from(leadVisits))[0]?.n).toBe(0);
    const [row] = await db.select().from(ai101Waitlist);
    expect(row).toMatchObject({ email: 'pat@example.com', visitorId: null });
    expect(await holdsSeedRows(db)).toBe(false);
    expect((await read()).sample).toBe(false);
  });

  it('refuses in production and beside real rows, and then writes nothing', async () => {
    const db = await testDatabase();
    await expect(seedLeadMagnets(db, NOW, { NODE_ENV: 'production' })).rejects.toThrow(LeadMagnetSeedRefused);
    expect((await db.select({ n: count() }).from(leadVisits))[0]?.n).toBe(0);
    await recordVisit(db, { vid: VID_A, page: 'perfect-week', tags: DM, src: null, referrer: null }, NOW - DAY);
    await expect(seedLeadMagnets(db, NOW, { NODE_ENV: 'test' })).rejects.toThrow(/already has visits or opt-ins/);
    expect((await db.select({ n: count() }).from(leadVisits))[0]?.n).toBe(1);
    expect((await db.select({ n: count() }).from(ai101Waitlist))[0]?.n).toBe(0);
    expect((await read()).sample).toBe(false);
  });

  it('writes nothing a GoHighLevel job would claim or a reminder would mail', async () => {
    const db = await testDatabase();
    await seedLeadMagnets(db, NOW, { NODE_ENV: 'test' });
    expect(await claimDueRows(db, NOW, 1000, null)).toEqual([]);
    expect(await claimDueRows(db, NOW, 1000, 'any-stamp')).toEqual([]);
    expect(await claimDueSkillPurchases(db, NOW, 1000, null)).toEqual([]);
    expect(await claimDueSkillPurchases(db, NOW, 1000, 'any-stamp')).toEqual([]);
    await enqueueLogins(db, NOW);
    const queued = await db.select({ id: ghlLogins.userId }).from(ghlLogins);
    expect(queued.filter((r) => r.id.startsWith('u_seed_lead_'))).toEqual([]);
    const learners = await db.select({ email: users.email, status: users.status }).from(users).where(eq(users.kind, 'learner'));
    const seeded = learners.filter((u) => u.email.startsWith('seed-lead-'));
    expect(seeded.length).toBeGreaterThan(0);
    expect(seeded.every((u) => u.status === 'invited' && u.email.endsWith('@example.com'))).toBe(true);
  });
});
