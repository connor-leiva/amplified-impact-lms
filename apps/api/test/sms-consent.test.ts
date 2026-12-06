// D-285, D-288: a learner's SMS opt-in from /learn/account, two boxes, against a real Postgres and a fake GoHighLevel.
//
// Storage: what a save records for each box (the number as E.164, the box, when, the box's exact words and their
// version, the policy version, the form and the page), what an opt-out of a box clears and records, and what is
// refused. The copy: the number and each ticked box's tag (`sms-consent`, `sms-marketing-consent`) reach GHL on
// consent, a box's tag leaves on that box's opt-out, a number without consent never leaves the database, only
// Amplified Impact's own location is ever written, and no GHL failure can touch a save.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { seedProduction } from '@ai/core/seed/curriculum';
import { SMS_FORMS, SMS_OPTIN, smsFormRecord } from '@ai/core/sms-consent';
import { build } from '../src/app';
import type { App } from '../src/app';
import { ai101Waitlist, smsConsentEvents, smsConsents, smsFormConsents, users } from '../src/db/schema';
import { BACKOFF_MS, SYSTEMIC_PAUSE_MS, runGhlSync } from '../src/jobs/ghl-sync';
import type { GhlSyncLog } from '../src/jobs/ghl-sync';
import { SMS_GHL_LOCATION, claimDueFormSms, claimDueSms, runGhlSmsSync } from '../src/jobs/ghl-sms';
import { syncStamp } from '../src/integrations/ghl';
import type { GhlConfig } from '../src/integrations/ghl';
import { TERMS_VERSION } from '../src/routes/ai101';
import { sourcePage } from '../src/routes/sms-consent';
import { fakeCrm } from './fake-ghl';
import { resetDatabase, testDatabase } from './helpers';

const NOW = Date.parse('2026-12-05T17:00:00Z');
const setNow = (ms: number) => void (process.env.FIXED_NOW = new Date(ms).toISOString());
const config: GhlConfig = { token: 'pit-test-token-123', locationId: SMS_GHL_LOCATION };
const PAGE = 'http://localhost/learn/account';

let app: App;
let pat = '';
let staff = '';

function capture(): GhlSyncLog & { lines: string[] } {
  const lines: string[] = [];
  const push = (level: string) => (o: Record<string, unknown>, m: string) => void lines.push(`${level} ${m} ${JSON.stringify(o)}`);
  return { lines, info: push('info'), warn: push('warn'), error: push('error') };
}

const put = (cookie: string, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  app.inject({ method: 'PUT', url: '/api/me/sms', headers: { cookie, 'content-type': 'application/json', ...headers }, payload: body });
/** Box 1 ticked (and box 2 as given). */
const optIn = (cookie = pat, phone = '(801) 555-0134', marketing = false) =>
  put(cookie, { phone, consent: true, marketing, version: SMS_OPTIN.version, sourceUrl: `${PAGE}?as=owner` });
/** Both boxes unticked. */
const optOut = (cookie = pat, phone = '(801) 555-0134') => put(cookie, { phone, consent: false, marketing: false, version: SMS_OPTIN.version, sourceUrl: PAGE });
/** The boxes as given. */
const boxes = (consent: boolean, marketing: boolean, phone = '(801) 555-0134') => put(pat, { phone, consent, marketing, version: SMS_OPTIN.version, sourceUrl: PAGE });
const NOTHING = { phone: null, consent: false, consentAt: null, optedOutAt: null, marketing: false, marketingAt: null, marketingOptedOutAt: null, version: 'sms-optin-v2' };

const row = async (userId = 'u-pat') => (await (await testDatabase()).select().from(smsConsents).where(eq(smsConsents.userId, userId)))[0];
const events = async (userId = 'u-pat') =>
  (await testDatabase()).select().from(smsConsentEvents).where(eq(smsConsentEvents.userId, userId)).orderBy(asc(smsConsentEvents.id));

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
  await db.insert(users).values([
    { id: 'u-pat', email: 'pat@example.com', name: 'Pat Buyer', kind: 'learner', tier: 'team', role: 'Team Owner', status: 'active', joined: NOW, seq: 900 },
    { id: 'u-kim', email: 'kim@example.com', name: 'Kim', kind: 'learner', tier: 'team', role: 'Agent', status: 'active', joined: NOW, seq: 901 },
  ]);
  pat = await app.signInAs('u-pat');
  staff = await app.signInAs('st_owner');
});

describe('GET /api/me/sms (D-285)', () => {
  it('nothing on record: no number, neither box opted in, and the version of the words the form shows', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/me/sms', headers: { cookie: pat } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toEqual(NOTHING);
  });

  it('is for learners: staff get a 403 to read or save', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/me/sms', headers: { cookie: staff } })).statusCode).toBe(403);
    expect((await optIn(staff)).statusCode).toBe(403);
  });
});

describe('PUT /api/me/sms: storing the consent (D-285, D-288)', () => {
  it('box 1 stores the number as E.164, the time, box 1’s exact words and version, the policy version, the form and the page', async () => {
    const res = await optIn();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ...NOTHING, phone: '+18015550134', consent: true, consentAt: NOW });
    expect(await row()).toMatchObject({
      phone: '+18015550134',
      smsConsent: true,
      consentAt: NOW,
      consentText: SMS_OPTIN.program,
      consentTextVersion: 'sms-optin-v2',
      termsVersion: TERMS_VERSION,
      sourceForm: 'learn-account-profile',
      // The page's origin and path; never its query.
      sourceUrl: PAGE,
      optedOutAt: null,
      confirmationSentAt: null,
      updatedAt: NOW,
      revision: 1,
      ghlSyncedAt: null,
      ghlAttempts: 0,
      // Box 2 untouched.
      marketingConsent: false,
      marketingConsentAt: null,
      marketingConsentText: null,
      marketingOptedOutAt: null,
    });
    expect(await events()).toEqual([
      expect.objectContaining({ kind: 'opt_in', box: 'program', at: NOW, phone: '+18015550134', consentText: SMS_OPTIN.program, consentTextVersion: 'sms-optin-v2', termsVersion: TERMS_VERSION, source: 'learn-account-profile', sourceUrl: PAGE }),
    ]);
  });

  it('box 2 alone stores box 2’s own proof in its own columns; box 1 stays off', async () => {
    const res = await boxes(false, true);
    expect(res.json()).toEqual({ ...NOTHING, phone: '+18015550134', marketing: true, marketingAt: NOW });
    expect(await row()).toMatchObject({
      phone: '+18015550134',
      smsConsent: false,
      consentAt: null,
      consentText: null,
      marketingConsent: true,
      marketingConsentAt: NOW,
      marketingConsentText: SMS_OPTIN.marketing,
      marketingConsentTextVersion: 'sms-optin-v2',
      marketingTermsVersion: TERMS_VERSION,
      marketingSourceForm: 'learn-account-profile',
      marketingSourceUrl: PAGE,
      marketingOptedOutAt: null,
      revision: 1,
    });
    expect((await events()).map((e) => [e.kind, e.box, e.consentText])).toEqual([['opt_in', 'marketing', SMS_OPTIN.marketing]]);
  });

  it('both boxes: two consents in one save, each with its own words, and a history row for each', async () => {
    await boxes(true, true);
    expect(await row()).toMatchObject({ smsConsent: true, consentText: SMS_OPTIN.program, marketingConsent: true, marketingConsentText: SMS_OPTIN.marketing, revision: 1 });
    expect((await events()).map((e) => [e.kind, e.box, e.consentText])).toEqual([
      ['opt_in', 'program', SMS_OPTIN.program],
      ['opt_in', 'marketing', SMS_OPTIN.marketing],
    ]);
  });

  it('unticking box 2 opts out of box 2 alone; box 1 and its proof stand', async () => {
    await boxes(true, true);
    const later = NOW + 86_400_000;
    setNow(later);
    const res = await boxes(true, false);
    expect(res.json()).toEqual({ ...NOTHING, phone: '+18015550134', consent: true, consentAt: NOW, marketing: false, marketingAt: NOW, marketingOptedOutAt: later });
    expect(await row()).toMatchObject({ smsConsent: true, optedOutAt: null, marketingConsent: false, marketingOptedOutAt: later, marketingOptOutSource: 'learn-account-profile', marketingConsentText: SMS_OPTIN.marketing, revision: 2, ghlSyncedAt: null });
    expect((await events()).map((e) => [e.kind, e.box])).toEqual([
      ['opt_in', 'program'],
      ['opt_in', 'marketing'],
      ['opt_out', 'marketing'],
    ]);
  });

  it('a consent from before the split (the one box, v1) reads as box 1 and is never rewritten by a save that keeps it', async () => {
    const v1 = 'Yes, text me session reminders, replay links, updates, and occasional offers and promotions from Amplified Impact at the number provided. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase. See our Privacy Policy and Terms.';
    await (await testDatabase()).insert(smsConsents).values({
      userId: 'u-pat',
      phone: '+18015550134',
      smsConsent: true,
      consentAt: NOW - 86_400_000,
      consentText: v1,
      consentTextVersion: 'sms-optin-v1',
      termsVersion: '2026-12-04',
      sourceForm: 'learn-account-profile',
      sourceUrl: PAGE,
      updatedAt: NOW - 86_400_000,
      revision: 1,
      ghlSyncedAt: NOW - 86_400_000,
    });
    const read = await app.inject({ method: 'GET', url: '/api/me/sms', headers: { cookie: pat } });
    expect(read.json()).toEqual({ ...NOTHING, phone: '+18015550134', consent: true, consentAt: NOW - 86_400_000 });
    // Saved again with box 1 ticked and box 2 not: nothing is written, and the v1 proof stands.
    expect((await boxes(true, false)).statusCode).toBe(200);
    expect(await row()).toMatchObject({ consentText: v1, consentTextVersion: 'sms-optin-v1', marketingConsent: false, revision: 1, ghlSyncedAt: NOW - 86_400_000 });
    expect(await events()).toEqual([]);
    // A tab from before the split sends no `marketing`; unticking its one box withdraws box 1 (and box 2, never on).
    const stale = await put(pat, { phone: '(801) 555-0134', consent: false, version: 'sms-optin-v1', sourceUrl: PAGE });
    expect(stale.statusCode).toBe(200);
    expect(await row()).toMatchObject({ smsConsent: false, optedOutAt: NOW, consentText: v1, marketingConsent: false });
    expect((await events()).map((e) => [e.kind, e.box])).toEqual([['opt_out', 'program']]);
  });

  it('opting out clears consent and records the time; the last consent’s proof stays, and the history has both', async () => {
    await optIn();
    const later = NOW + 86_400_000;
    setNow(later);
    const res = await optOut();
    expect(res.json()).toEqual({ ...NOTHING, phone: '+18015550134', consent: false, consentAt: NOW, optedOutAt: later });
    expect(await row()).toMatchObject({ smsConsent: false, optedOutAt: later, optOutSource: 'learn-account-profile', consentAt: NOW, consentText: SMS_OPTIN.program, revision: 2, ghlSyncedAt: null });
    expect((await events()).map((e) => [e.kind, e.at])).toEqual([
      ['opt_in', NOW],
      ['opt_out', later],
    ]);
  });

  it('either box counts only with a number: ticked with none is refused against the phone field, and nothing is stored', async () => {
    for (const [consent, marketing] of [
      [true, false],
      [false, true],
    ] as const) {
      const res = await boxes(consent, marketing, '');
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ error: 'Add your mobile number to get texts.', field: 'phone' });
    }
    expect(await row()).toBeUndefined();
    expect(await events()).toEqual([]);
  });

  it('refuses a number that isn’t one, and a consent to words the form no longer shows', async () => {
    expect((await optIn(pat, '555-0134')).json()).toEqual({ error: 'Enter a valid mobile number.', field: 'phone' });
    // A page from before the split ticking its one box (v1), or box 2 under any other version.
    for (const body of [
      { phone: '8015550134', consent: true, version: 'sms-optin-v1', sourceUrl: PAGE },
      { phone: '8015550134', consent: false, marketing: true, version: 'sms-optin-v0', sourceUrl: PAGE },
    ]) {
      const stale = await put(pat, body);
      expect(stale.statusCode).toBe(422);
      expect(stale.json()).toEqual({ error: 'This page is out of date. Reload it and try again.', field: 'consent' });
    }
    expect(await row()).toBeUndefined();
  });

  it('a number with the box unchecked is kept, not consented, and never due for GoHighLevel', async () => {
    const res = await put(pat, { phone: '801.555.0134', consent: false, marketing: false, sourceUrl: PAGE });
    expect(res.json()).toMatchObject({ phone: '+18015550134', consent: false, consentAt: null, marketing: false });
    expect(await row()).toMatchObject({ phone: '+18015550134', smsConsent: false, consentAt: null, consentText: null, marketingConsent: false, revision: 0 });
    expect((await events()).map((e) => [e.kind, e.box])).toEqual([['phone', null]]);
    expect(await claimDueSms(await testDatabase(), NOW, 25, syncStamp(config))).toEqual([]);
  });

  it('saving the same opt-in again writes nothing and keeps the first proof', async () => {
    await optIn();
    setNow(NOW + 60_000);
    const again = await optIn(pat, '+1 801 555 0134');
    expect(again.json()).toMatchObject({ consent: true, consentAt: NOW });
    expect((await events()).length).toBe(1);
    expect((await row())!.revision).toBe(1);
  });

  it('stores only a page of this app’s own: another origin is refused', async () => {
    const elsewhere = await put(pat, { phone: '8015550134', consent: true, version: SMS_OPTIN.version, sourceUrl: 'https://elsewhere.example/learn/account' });
    expect(elsewhere.statusCode).toBe(400);
    const notWeb = await put(pat, { phone: '8015550134', consent: true, version: SMS_OPTIN.version, sourceUrl: 'javascript:alert(1)' });
    expect(notWeb.statusCode).toBe(400);
    expect(sourcePage('https://learn.amplifiedimpact.io/learn/account?as=owner#x', () => true)).toBe('https://learn.amplifiedimpact.io/learn/account');
    expect(await row()).toBeUndefined();
  });

  it('a request from another site is refused before anything is read', async () => {
    const res = await optIn(pat).then(() => put(pat, { phone: '8015550134', consent: false, sourceUrl: PAGE }, { origin: 'https://elsewhere.example' }));
    expect(res.statusCode).toBe(403);
    expect((await row())!.smsConsent).toBe(true);
  });

  it('the database refuses a consent to either box without its proof, and a history row naming no real box', async () => {
    const db = await testDatabase();
    await expect(db.insert(smsConsents).values({ userId: 'u-kim', phone: '+18015550199', smsConsent: true, updatedAt: NOW })).rejects.toThrow();
    await expect(db.insert(smsConsents).values({ userId: 'u-kim', phone: '+18015550199', marketingConsent: true, updatedAt: NOW })).rejects.toThrow();
    await expect(db.insert(smsConsents).values({ userId: 'u-kim', phone: '8015550199', updatedAt: NOW })).rejects.toThrow();
    await expect(db.insert(smsConsentEvents).values({ userId: 'u-kim', kind: 'opt_in', box: 'promos', at: NOW, source: 'learn-account-profile' })).rejects.toThrow();
  });

  it('a save never calls GoHighLevel, so no GHL state can fail it', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
    try {
      expect((await optIn()).statusCode).toBe(200);
      expect((await optOut()).statusCode).toBe(200);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('the GoHighLevel copy (D-285)', () => {
  it('an opt-in: the contact’s number in the upsert and `sms-consent` added; the row is marked synced', async () => {
    await optIn();
    const crm = fakeCrm();
    const log = capture();
    const run = await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log });
    expect(run).toMatchObject({ ran: true, claimed: 1, synced: 1, failed: 0 });
    expect(crm.phoneOf('pat@example.com')).toBe('+18015550134');
    expect(crm.tagsOf('pat@example.com')).toEqual(['sms-consent']);
    expect(crm.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /contacts/upsert', 'POST /contacts/c-1/tags']);
    expect(crm.calls[0]!.body).toMatchObject({ locationId: SMS_GHL_LOCATION, email: 'pat@example.com', firstName: 'Pat', lastName: 'Buyer', phone: '+18015550134' });
    expect(crm.calls[0]!.body).not.toHaveProperty('tags');
    expect(await row()).toMatchObject({ ghlContactId: 'c-1', ghlSyncedAt: NOW, ghlError: null, ghlSyncStamp: syncStamp(config) });
    // Nothing more to do, and nothing in the log names the learner or their number.
    expect(await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log })).toMatchObject({ claimed: 0 });
    expect(log.lines.join('\n')).not.toMatch(/pat@example|Pat|555|8015550134/);
  });

  it('an opt-out: `sms-consent` removed, the number not sent again, and no workflow call anywhere', async () => {
    const crm = fakeCrm();
    await optIn();
    await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() });
    setNow(NOW + 60_000);
    await optOut(pat, '');
    const run = await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() });
    expect(run).toMatchObject({ claimed: 1, synced: 1 });
    expect(crm.tagsOf('pat@example.com')).toEqual([]);
    const last = crm.calls.slice(2);
    expect(last.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /contacts/upsert', 'DELETE /contacts/c-1/tags']);
    expect(last[0]!.body).not.toHaveProperty('phone');
    expect(last[1]!.body).toEqual({ tags: ['sms-consent'] });
    expect(crm.calls.every((c) => c.path.startsWith('/contacts/'))).toBe(true);
    expect(await row()).toMatchObject({ smsConsent: false, ghlSyncedAt: NOW + 60_000 });
  });

  it('box 2: the number and `sms-marketing-consent` added, and `sms-consent` never put on for it', async () => {
    await boxes(false, true);
    const crm = fakeCrm();
    expect(await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() })).toMatchObject({ claimed: 1, synced: 1 });
    expect(crm.phoneOf('pat@example.com')).toBe('+18015550134');
    expect(crm.tagsOf('pat@example.com')).toEqual(['sms-marketing-consent']);
    expect(crm.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /contacts/upsert', 'POST /contacts/c-1/tags']);
  });

  it('both boxes, then box 2 unticked: both tags on, then only `sms-marketing-consent` taken off', async () => {
    const crm = fakeCrm();
    await boxes(true, true);
    await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() });
    expect(crm.tagsOf('pat@example.com')).toEqual(['sms-consent', 'sms-marketing-consent']);
    setNow(NOW + 60_000);
    await boxes(true, false);
    expect(await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() })).toMatchObject({ claimed: 1, synced: 1 });
    expect(crm.tagsOf('pat@example.com')).toEqual(['sms-consent']);
    const last = crm.calls.slice(2);
    // Box 1 is still a consent, so the number goes with it; box 2's tag comes off.
    expect(last.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /contacts/upsert', 'POST /contacts/c-1/tags', 'DELETE /contacts/c-1/tags']);
    expect(last[2]!.body).toEqual({ tags: ['sms-marketing-consent'] });
  });

  it('a box never ticked is left alone: opting out of box 1 never touches a `sms-marketing-consent` given elsewhere', async () => {
    const crm = fakeCrm();
    await optIn();
    await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() });
    // Box 2's tag was put on in GHL by some other path; this learner never ticked box 2 here.
    await crm.fetch('https://services.leadconnectorhq.com/contacts/c-1/tags', { method: 'POST', body: JSON.stringify({ tags: ['sms-marketing-consent'] }) });
    setNow(NOW + 60_000);
    await optOut(pat, '');
    await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() });
    expect(crm.calls.filter((c) => c.method === 'DELETE').map((c) => c.body)).toEqual([{ tags: ['sms-consent'] }]);
    expect(crm.tagsOf('pat@example.com')).toEqual(['sms-marketing-consent']);
  });

  it('copies only to Amplified Impact’s own location: any other gets no call, and the rows wait', async () => {
    await optIn();
    for (const locationId of ['loc-abc', 'someOtherLocation123']) {
      const crm = fakeCrm();
      const log = capture();
      const run = await runGhlSmsSync({ db: await testDatabase(), config: { ...config, locationId }, fetch: crm.fetch, log });
      expect(run).toEqual({ ran: false, claimed: 0, synced: 0, created: 0, failed: 0, gaveUp: 0 });
      expect(crm.calls).toEqual([]);
      expect(log.lines).toEqual([expect.stringMatching(/^warn SMS consents were not copied: GHL_LOCATION_ID is not Amplified Impact’s location/)]);
    }
    expect(await row()).toMatchObject({ ghlSyncedAt: null, ghlAttempts: 0 });
  });

  it('a refused request backs off and is retried; the save it came from stands', async () => {
    await optIn();
    const crm = fakeCrm({ upsert: 422 });
    const log = capture();
    const run = await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log });
    expect(run).toMatchObject({ claimed: 1, synced: 0, failed: 1 });
    expect(await row()).toMatchObject({ smsConsent: true, ghlSyncedAt: null, ghlAttempts: 1, ghlError: 'upsert:rejected:422', ghlNextAttemptAt: NOW + BACKOFF_MS[0]! });
    expect(log.lines.join('\n')).not.toMatch(/pat@example|8015550134/);
    // Due again after the backoff, and through then.
    setNow(NOW + BACKOFF_MS[0]!);
    const ok = fakeCrm();
    expect(await runGhlSmsSync({ db: await testDatabase(), config, fetch: ok.fetch, log })).toMatchObject({ synced: 1 });
    expect(ok.tagsOf('pat@example.com')).toEqual(['sms-consent']);
  });

  it('GHL down pauses the loop without spending the row’s retries', async () => {
    await optIn();
    const crm = fakeCrm({ upsert: 503 });
    const run = await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() });
    expect(run.paused).toMatchObject({ kind: 'server', status: 503, rowsDeferred: 1 });
    expect(await row()).toMatchObject({ ghlAttempts: 0, ghlNextAttemptAt: NOW + SYSTEMIC_PAUSE_MS, ghlError: 'upsert:server:503' });
  });

  it('a failed tag removal leaves the opt-out due, and a later tick finishes it', async () => {
    const fail: { tags?: number } = {};
    const crm = fakeCrm(fail);
    await optIn();
    await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() });
    await optOut();
    fail.tags = 422;
    expect(await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() })).toMatchObject({ failed: 1 });
    expect(await row()).toMatchObject({ smsConsent: false, ghlSyncedAt: null, ghlError: 'tags:rejected:422', ghlNextAttemptAt: NOW + BACKOFF_MS[0]! });
    expect(crm.tagsOf('pat@example.com')).toEqual(['sms-consent']);
    delete fail.tags;
    setNow(NOW + BACKOFF_MS[0]!);
    expect(await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() })).toMatchObject({ synced: 1 });
    expect(crm.tagsOf('pat@example.com')).toEqual([]);
  });

  it('a save during a sync is never marked done by that sync: the newer one is copied next', async () => {
    await optIn();
    const crm = fakeCrm();
    let saved = false;
    // GHL answers the opt-in's upsert only after the learner has opted out in another tab.
    const racing = (async (url: string | URL | Request, init?: RequestInit) => {
      if (!saved) {
        saved = true;
        expect((await optOut()).statusCode).toBe(200);
      }
      return crm.fetch(url, init);
    }) as typeof fetch;
    await runGhlSmsSync({ db: await testDatabase(), config, fetch: racing, log: capture() });
    expect(await row()).toMatchObject({ smsConsent: false, revision: 2, ghlSyncedAt: null, ghlNextAttemptAt: null });
    // The next tick copies the opt-out, so GHL ends where the learner did.
    await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() });
    expect(crm.tagsOf('pat@example.com')).toEqual([]);
    expect(await row()).toMatchObject({ ghlSyncedAt: NOW });
  });
});

// D-287: the consents given on public sign-up forms (the /ai101 waitlist), copied by the same guarded loop.
describe('the GoHighLevel copy of a form consent (D-287)', () => {
  const FORM_PAGE = 'https://www.amplifiedimpact.io/ai101';
  /** A submission of the /ai101 waitlist, as the route records it: box 1 ticked unless said otherwise. */
  const formConsent = async (
    email = 'sam@example.com',
    phone: string | null = '+18605550101',
    at = NOW,
    name: string | null = 'Sam',
    ticked: { program: boolean; marketing: boolean } = { program: true, marketing: false },
  ) => {
    const [r] = await (await testDatabase())
      .insert(smsFormConsents)
      .values({ ...smsFormRecord({ phone, ...ticked }, { now: at, sourceUrl: FORM_PAGE, termsVersion: TERMS_VERSION }, SMS_FORMS.ai101Waitlist), email, name })
      .returning();
    return r!;
  };
  const formRows = async () => (await testDatabase()).select().from(smsFormConsents).orderBy(asc(smsFormConsents.id));

  it('a ticked box on /ai101: the number and `sms-consent` in Amplified Impact’s location, contacts only; marked synced', async () => {
    await formConsent();
    const crm = fakeCrm();
    const log = capture();
    const run = await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log });
    expect(run).toMatchObject({ ran: true, claimed: 1, synced: 1, created: 1, failed: 0 });
    expect(crm.phoneOf('sam@example.com')).toBe('+18605550101');
    expect(crm.tagsOf('sam@example.com')).toEqual(['sms-consent']);
    expect(crm.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /contacts/upsert', 'POST /contacts/c-1/tags']);
    expect(crm.calls[0]!.body).toMatchObject({ locationId: SMS_GHL_LOCATION, email: 'sam@example.com', firstName: 'Sam', phone: '+18605550101' });
    expect(crm.calls.every((c) => c.path.startsWith('/contacts/'))).toBe(true);
    expect(await formRows()).toEqual([expect.objectContaining({ ghlContactId: 'c-1', ghlSyncedAt: NOW, ghlError: null, ghlSyncStamp: syncStamp(config), ghlAttempts: 1 })]);
    // Done: the next tick claims nothing, and no line of the log names the visitor or their number.
    expect(await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log })).toMatchObject({ claimed: 0 });
    expect(log.lines.join('\n')).not.toMatch(/sam@example|Sam|555|8605550101/);
  });

  it('end to end: the waitlist sync sends the name and tags but never the number or `sms-consent`; only this loop does', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/ai101/waitlist',
      headers: { 'content-type': 'application/json', origin: 'http://localhost' },
      payload: { firstName: 'Sam', email: 'sam@example.com', brokerage: 'Northline', phone: '(860) 555-0101', smsConsent: true, smsMarketing: true, smsVersion: SMS_OPTIN.version, website: '' },
    });
    expect(res.statusCode).toBe(201);
    const crm = fakeCrm();
    const otherLocation = { ...config, locationId: 'someOtherLocation123' };
    // The waitlist's own loop, on whatever location is configured: the contact, no number, no SMS tag.
    await runGhlSync({ db: await testDatabase(), config: otherLocation, fetch: crm.fetch, log: capture() });
    expect(crm.calls.length).toBeGreaterThan(0);
    expect(crm.phoneOf('sam@example.com')).toBeUndefined();
    expect(crm.tagsOf('sam@example.com')).not.toContain('sms-consent');
    expect(crm.tagsOf('sam@example.com')).not.toContain('sms-marketing-consent');
    // The guarded loop, on any other location: nothing at all.
    const before = crm.calls.length;
    expect(await runGhlSmsSync({ db: await testDatabase(), config: otherLocation, fetch: crm.fetch, log: capture() })).toMatchObject({ ran: false });
    expect(crm.calls.length).toBe(before);
    // On Amplified Impact's own location: the number and the tag.
    const own = fakeCrm();
    expect(await runGhlSmsSync({ db: await testDatabase(), config, fetch: own.fetch, log: capture() })).toMatchObject({ synced: 1 });
    expect(own.phoneOf('sam@example.com')).toBe('+18605550101');
    expect(own.tagsOf('sam@example.com')).toEqual(['sms-consent', 'sms-marketing-consent']);
    expect((await (await testDatabase()).select().from(ai101Waitlist)).map((r) => r.smsConsent)).toEqual([true]);
  });

  it('box 2 alone on a form: the number and `sms-marketing-consent` only', async () => {
    await formConsent('sam@example.com', '+18605550101', NOW, 'Sam', { program: false, marketing: true });
    const crm = fakeCrm();
    expect(await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() })).toMatchObject({ synced: 1 });
    expect(crm.tagsOf('sam@example.com')).toEqual(['sms-marketing-consent']);
    expect(crm.phoneOf('sam@example.com')).toBe('+18605550101');
  });

  it('a submission with nothing ticked is never due: no call, no number sent, and it is not counted as waiting', async () => {
    await formConsent('sam@example.com', '+18605550101', NOW, 'Sam', { program: false, marketing: false });
    await formConsent('lee@example.com', null, NOW + 1, 'Lee', { program: false, marketing: false });
    const crm = fakeCrm();
    expect(await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() })).toMatchObject({ claimed: 0 });
    expect(crm.calls).toEqual([]);
    const log = capture();
    await runGhlSmsSync({ db: await testDatabase(), config: { ...config, locationId: 'loc-abc' }, fetch: crm.fetch, log });
    expect(log.lines).toEqual([]);
  });

  it('an opt-out of box 1 on /learn/account withdraws a form’s box 1 alone: box 2 from the same form is still copied', async () => {
    await formConsent('pat@example.com', '+18015550134', NOW - 120_000, 'Pat', { program: true, marketing: true });
    setNow(NOW - 60_000);
    await optIn();
    setNow(NOW);
    await optOut(pat, '');
    const crm = fakeCrm();
    await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() });
    expect(crm.tagsOf('pat@example.com')).toEqual(['sms-marketing-consent']);
  });

  it('copies only to Amplified Impact’s own location: any other gets no call, the form consents wait, and the count says so', async () => {
    await formConsent();
    await formConsent('lee@example.com', '+18605550102', NOW + 1);
    for (const locationId of ['loc-abc', 'someOtherLocation123']) {
      const crm = fakeCrm();
      const log = capture();
      const run = await runGhlSmsSync({ db: await testDatabase(), config: { ...config, locationId }, fetch: crm.fetch, log });
      expect(run).toEqual({ ran: false, claimed: 0, synced: 0, created: 0, failed: 0, gaveUp: 0 });
      expect(crm.calls).toEqual([]);
      expect(log.lines).toEqual([expect.stringMatching(/^warn SMS consents were not copied: .* \{"waiting":2\}$/)]);
    }
    expect((await formRows()).map((r) => [r.ghlSyncedAt, r.ghlAttempts])).toEqual([[null, 0], [null, 0]]);
  });

  it('an opt-out on /learn/account after the form consent withdraws it: marked done with no call, the tag never added', async () => {
    // Pat ticked the box on /ai101, then opted in and out on their Account page.
    await formConsent('Pat@Example.com', '+18015550134', NOW - 120_000, 'Pat');
    setNow(NOW - 60_000);
    await optIn();
    setNow(NOW);
    await optOut(pat, '');
    const crm = fakeCrm();
    const run = await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() });
    expect(run).toMatchObject({ claimed: 2, failed: 0 });
    // The learner's own row is copied (an opt-out); the form consent is never sent.
    expect(crm.tagsOf('pat@example.com')).toEqual([]);
    expect(crm.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/tags'))).toEqual([]);
    expect(crm.phoneOf('pat@example.com')).toBeUndefined();
    expect(await formRows()).toEqual([expect.objectContaining({ ghlSyncedAt: NOW, ghlContactId: null, ghlError: null })]);
  });

  it('a form consent after the opt-out is a new yes, and is copied', async () => {
    await optIn();
    setNow(NOW + 60_000);
    await optOut(pat, '');
    await formConsent('pat@example.com', '+18015550134', NOW + 120_000, 'Pat');
    setNow(NOW + 180_000);
    const crm = fakeCrm();
    await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() });
    expect(crm.tagsOf('pat@example.com')).toEqual(['sms-consent']);
    expect(crm.phoneOf('pat@example.com')).toBe('+18015550134');
  });

  it('a refused request backs off and is retried, then gives up after the last attempt; the consent stays on record', async () => {
    await formConsent();
    const crm = fakeCrm({ upsert: 422 });
    const log = capture();
    expect(await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log })).toMatchObject({ claimed: 1, synced: 0, failed: 1 });
    expect(await formRows()).toEqual([expect.objectContaining({ ghlSyncedAt: null, ghlAttempts: 1, ghlError: 'upsert:rejected:422', ghlNextAttemptAt: NOW + BACKOFF_MS[0]! })]);
    // Not due before the backoff.
    expect(await claimDueFormSms(await testDatabase(), NOW + BACKOFF_MS[0]! - 1)).toEqual([]);
    expect(log.lines.join('\n')).not.toMatch(/sam@example|8605550101/);
    // Due again after it, and through then.
    setNow(NOW + BACKOFF_MS[0]!);
    const ok = fakeCrm();
    expect(await runGhlSmsSync({ db: await testDatabase(), config, fetch: ok.fetch, log })).toMatchObject({ synced: 1 });
    expect(ok.tagsOf('sam@example.com')).toEqual(['sms-consent']);
    expect(await formRows()).toEqual([expect.objectContaining({ phone: '+18605550101', consentTextVersion: SMS_OPTIN.version })]);
  });

  it('GHL down pauses the pass without spending the rows’ retries, and the next ones wait too', async () => {
    await formConsent();
    await formConsent('lee@example.com', '+18605550102', NOW + 1);
    const crm = fakeCrm({ upsert: 503 });
    const run = await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() });
    expect(run.paused).toMatchObject({ kind: 'server', status: 503, rowsDeferred: 2 });
    expect(crm.calls).toHaveLength(1);
    expect((await formRows()).map((r) => [r.ghlAttempts, r.ghlNextAttemptAt, r.ghlError])).toEqual([
      [0, NOW + SYSTEMIC_PAUSE_MS, 'upsert:server:503'],
      [0, NOW + SYSTEMIC_PAUSE_MS, 'upsert:server:503'],
    ]);
  });

  it('a pause in the learners’ pass leaves the form consents untouched for the next tick', async () => {
    await optIn();
    await formConsent();
    const crm = fakeCrm({ upsert: 503 });
    const run = await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() });
    expect(run.paused).toMatchObject({ kind: 'server', rowsDeferred: 1 });
    expect(crm.calls).toHaveLength(1);
    expect(await formRows()).toEqual([expect.objectContaining({ ghlAttempts: 0, ghlNextAttemptAt: null, ghlSyncedAt: null, ghlError: null })]);
  });

  it('a consent with no name is copied by its email and number alone', async () => {
    await formConsent('anon@example.com', '+447700900123', NOW, null);
    const crm = fakeCrm();
    expect(await runGhlSmsSync({ db: await testDatabase(), config, fetch: crm.fetch, log: capture() })).toMatchObject({ synced: 1 });
    expect(crm.calls[0]!.body).toMatchObject({ email: 'anon@example.com', phone: '+447700900123' });
    expect(crm.calls[0]!.body).not.toHaveProperty('firstName');
  });
});
