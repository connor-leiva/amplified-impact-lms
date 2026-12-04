// D-279: a learner's SMS opt-in from /learn/account, against a real Postgres and a fake GoHighLevel.
//
// Storage: what a save records (the number as E.164, the box, when, the exact words and their version, the
// policy version, the form and the page), what an opt-out clears and records, and what is refused. The copy:
// the number and `sms-consent` reach GHL on consent, the tag leaves on an opt-out, a number without consent
// never leaves the database, only Amplified Impact's own location is ever written, and no GHL failure can
// touch a save.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { seedProduction } from '@ai/core/seed/curriculum';
import { SMS_OPTIN, SMS_OPTIN_TEXT } from '@ai/core/sms-consent';
import { build } from '../src/app';
import type { App } from '../src/app';
import { smsConsentEvents, smsConsents, users } from '../src/db/schema';
import { BACKOFF_MS, SYSTEMIC_PAUSE_MS } from '../src/jobs/ghl-sync';
import type { GhlSyncLog } from '../src/jobs/ghl-sync';
import { SMS_GHL_LOCATION, claimDueSms, runGhlSmsSync } from '../src/jobs/ghl-sms';
import { syncStamp } from '../src/integrations/ghl';
import type { GhlConfig } from '../src/integrations/ghl';
import { TERMS_VERSION } from '../src/routes/ai101';
import { sourcePage } from '../src/routes/sms-consent';
import { fakeCrm } from './fake-ghl';
import { resetDatabase, testDatabase } from './helpers';

const NOW = Date.parse('2026-12-04T17:00:00Z');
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
const optIn = (cookie = pat, phone = '(801) 555-0134') => put(cookie, { phone, consent: true, version: SMS_OPTIN.version, sourceUrl: `${PAGE}?as=owner` });
const optOut = (cookie = pat, phone = '(801) 555-0134') => put(cookie, { phone, consent: false, version: SMS_OPTIN.version, sourceUrl: PAGE });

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

describe('GET /api/me/sms (D-279)', () => {
  it('nothing on record: no number, not opted in, and the version of the words the form shows', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/me/sms', headers: { cookie: pat } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toEqual({ phone: null, consent: false, consentAt: null, optedOutAt: null, version: 'sms-optin-v1' });
  });

  it('is for learners: staff get a 403 to read or save', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/me/sms', headers: { cookie: staff } })).statusCode).toBe(403);
    expect((await optIn(staff)).statusCode).toBe(403);
  });
});

describe('PUT /api/me/sms: storing the consent (D-279)', () => {
  it('an opt-in stores the number as E.164, the time, the exact words and version, the policy version, the form and the page', async () => {
    const res = await optIn();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ phone: '+18015550134', consent: true, consentAt: NOW, optedOutAt: null, version: 'sms-optin-v1' });
    expect(await row()).toMatchObject({
      phone: '+18015550134',
      smsConsent: true,
      consentAt: NOW,
      consentText: SMS_OPTIN_TEXT,
      consentTextVersion: 'sms-optin-v1',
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
    });
    expect(await events()).toEqual([
      expect.objectContaining({ kind: 'opt_in', at: NOW, phone: '+18015550134', consentText: SMS_OPTIN_TEXT, consentTextVersion: 'sms-optin-v1', termsVersion: TERMS_VERSION, source: 'learn-account-profile', sourceUrl: PAGE }),
    ]);
  });

  it('opting out clears consent and records the time; the last consent’s proof stays, and the history has both', async () => {
    await optIn();
    const later = NOW + 86_400_000;
    setNow(later);
    const res = await optOut();
    expect(res.json()).toEqual({ phone: '+18015550134', consent: false, consentAt: NOW, optedOutAt: later, version: 'sms-optin-v1' });
    expect(await row()).toMatchObject({ smsConsent: false, optedOutAt: later, optOutSource: 'learn-account-profile', consentAt: NOW, consentText: SMS_OPTIN_TEXT, revision: 2, ghlSyncedAt: null });
    expect((await events()).map((e) => [e.kind, e.at])).toEqual([
      ['opt_in', NOW],
      ['opt_out', later],
    ]);
  });

  it('the box counts only with a number: checked with none is refused against the phone field, and nothing is stored', async () => {
    const res = await optIn(pat, '');
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ error: 'Add your mobile number to get texts.', field: 'phone' });
    expect(await row()).toBeUndefined();
    expect(await events()).toEqual([]);
  });

  it('refuses a number that isn’t one, and a consent to words the form no longer shows', async () => {
    expect((await optIn(pat, '555-0134')).json()).toEqual({ error: 'Enter a valid mobile number.', field: 'phone' });
    const stale = await put(pat, { phone: '8015550134', consent: true, version: 'sms-optin-v0', sourceUrl: PAGE });
    expect(stale.statusCode).toBe(422);
    expect(stale.json()).toEqual({ error: 'This page is out of date. Reload it and try again.', field: 'consent' });
    expect(await row()).toBeUndefined();
  });

  it('a number with the box unchecked is kept, not consented, and never due for GoHighLevel', async () => {
    const res = await put(pat, { phone: '801.555.0134', consent: false, sourceUrl: PAGE });
    expect(res.json()).toMatchObject({ phone: '+18015550134', consent: false, consentAt: null });
    expect(await row()).toMatchObject({ phone: '+18015550134', smsConsent: false, consentAt: null, consentText: null, revision: 0 });
    expect((await events()).map((e) => e.kind)).toEqual(['phone']);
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

  it('the database refuses a consent without its proof', async () => {
    const db = await testDatabase();
    await expect(db.insert(smsConsents).values({ userId: 'u-kim', phone: '+18015550199', smsConsent: true, updatedAt: NOW })).rejects.toThrow();
    await expect(db.insert(smsConsents).values({ userId: 'u-kim', phone: '8015550199', updatedAt: NOW })).rejects.toThrow();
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

describe('the GoHighLevel copy (D-279)', () => {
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
