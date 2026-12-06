// D-290: Twilio SMS against a real Postgres, a fake Twilio (the global fetch) and a fake GoHighLevel.
//
// The opt-in confirmation: one text through the Messaging Service (its SID, never a From number) when a submission
// newly ticks a box, once per number per box, in exactly the words for the boxes it confirms, with Twilio's message
// SID and status recorded, all behind SMS_ENABLED (off: logged, never sent; consent storage and GHL tagging still run).
// The two webhooks: signed by Twilio or refused; STOP opts the number out of both kinds and puts `sms-optout` and SMS
// DND on its GHL contact; START takes them off again, only for a number with a consent on record, and texts resume
// only for the kinds it consented to; an unticked box is never an opt-out. Nothing here is a real credential: the
// token and SIDs below are placeholders.
import { createHmac } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { seedProduction } from '@ai/core/seed/curriculum';
import { SMS_FORMS, SMS_OPTIN, smsFormRecord } from '@ai/core/sms-consent';
import { SMS_CONFIRM_BOTH, SMS_CONFIRM_MARKETING, SMS_CONFIRM_PROGRAM } from '@ai/core/sms-messaging';
import { build } from '../src/app';
import type { App } from '../src/app';
import { smsConsents, smsFormConsents, smsKeywordEvents, smsMessages, smsOptOuts, users } from '../src/db/schema';
import { SMS_GHL_LOCATION, runGhlSmsSync } from '../src/jobs/ghl-sms';
import type { GhlSyncLog } from '../src/jobs/ghl-sync';
import type { GhlConfig } from '../src/integrations/ghl';
import { twilioSignature, verifyTwilioSignature } from '../src/integrations/twilio';
import { TERMS_VERSION } from '../src/routes/ai101';
import { EMPTY_TWIML } from '../src/routes/twilio-webhooks';
import { SMS_BACKOFF_MS, formConfirmation, queueConfirmation, runSmsSender, settleSms } from '../src/sms/messages';
import type { SmsDeps } from '../src/sms/messages';
import { fakeCrm } from './fake-ghl';
import { resetDatabase, testDatabase } from './helpers';

const NOW = Date.parse('2026-12-06T17:00:00Z');
const setNow = (ms: number) => void (process.env.FIXED_NOW = new Date(ms).toISOString());
// Placeholders, not credentials.
const TOKEN = 'placeholder-twilio-auth-token';
const ACCOUNT = 'ACplaceholderaccount';
const SERVICE = 'MGplaceholderservice';
const APP_URL = 'https://learn.amplifiedimpact.io';
const INBOUND = `${APP_URL}/api/webhooks/twilio/inbound`;
const STATUS = `${APP_URL}/api/webhooks/twilio/status`;
const ghl: GhlConfig = { token: 'pit-placeholder', locationId: SMS_GHL_LOCATION };
const PAGE = 'http://localhost/learn/account';

// The three texts, typed out again here as the oracle, character for character.
const TEXT_PROGRAM =
  "Amplified Impact: You're opted in to session reminders, replay links, and program updates. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.";
const TEXT_MARKETING =
  "Amplified Impact: You're opted in to occasional offers and promotions. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.";
const TEXT_BOTH =
  "Amplified Impact: You're opted in to session reminders, replay links, program updates, and occasional offers and promotions. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.";

let app: App;
let lines: string[] = [];
let pat = '';
let twilio: ReturnType<typeof fakeTwilio>;

/** A fake Twilio Messages API: records each request; answers 201 with a new SID, or `fail` with an error body. */
function fakeTwilio() {
  const requests: { url: string; authorization: string; form: URLSearchParams }[] = [];
  let n = 0;
  const state = { fail: 0 };
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    requests.push({ url: String(url), authorization: headers.Authorization ?? '', form: new URLSearchParams(String(init?.body ?? '')) });
    // Twilio's error bodies can quote the number; none of it may reach a log.
    if (state.fail) return new Response(JSON.stringify({ code: 20500, message: 'Trouble sending to +18605550101', status: state.fail }), { status: state.fail });
    n += 1;
    return new Response(JSON.stringify({ sid: `SM${String(n).padStart(32, '0')}`, status: 'accepted', to: '+18605550101' }), { status: 201 });
  });
  return { fetch, requests, state, bodies: () => requests.map((r) => r.form.get('Body')), to: () => requests.map((r) => r.form.get('To')) };
}

function capture(): GhlSyncLog & { lines: string[] } {
  const out: string[] = [];
  const push = (level: string) => (o: Record<string, unknown>, m: string) => void out.push(`${level} ${m} ${JSON.stringify(o)}`);
  return { lines: out, info: push('info'), warn: push('warn'), error: push('error') };
}

/** Twilio's documented algorithm, written out here on its own: the URL, then each field's name and value by name. */
function sign(url: string, fields: Record<string, string>, token = TOKEN): string {
  const data = url + Object.keys(fields).sort().map((k) => k + fields[k]).join('');
  return createHmac('sha1', token).update(Buffer.from(data, 'utf8')).digest('base64');
}

const FORM = { 'content-type': 'application/x-www-form-urlencoded' };
/** A POST to a webhook, signed for `url` unless headers say otherwise. */
const hook = (url: string, fields: Record<string, string>, headers: Record<string, string> = { 'x-twilio-signature': sign(url, fields) }) =>
  app.inject({ method: 'POST', url: new URL(url).pathname, payload: new URLSearchParams(fields).toString(), headers: { ...FORM, ...headers } });
let sids = 0;
/** A reply to the Messaging Service, as Twilio posts it. */
const replyFields = (from: string, body: string, extra: Record<string, string> = {}) => {
  const sid = `SMin${String(++sids).padStart(30, '0')}`;
  return { ToCountry: 'US', SmsMessageSid: sid, NumMedia: '0', SmsSid: sid, SmsStatus: 'received', Body: body, To: '+18015550000', NumSegments: '1', MessageSid: sid, AccountSid: ACCOUNT, MessagingServiceSid: SERVICE, From: from, ApiVersion: '2010-04-01', ...extra };
};
const reply = (from: string, body: string, extra: Record<string, string> = {}) => hook(INBOUND, replyFields(from, body, extra));
const status = (sid: string, messageStatus: string, extra: Record<string, string> = {}) =>
  hook(STATUS, { SmsSid: sid, SmsStatus: messageStatus, MessageStatus: messageStatus, To: '+18605550101', MessagingServiceSid: SERVICE, MessageSid: sid, AccountSid: ACCOUNT, ApiVersion: '2010-04-01', ...extra });

/** The /ai101 waitlist, box 1 ticked unless said otherwise. */
const waitlist = (email: string, phone: string | null, boxes: { program?: boolean; marketing?: boolean } = {}) =>
  app.inject({
    method: 'POST',
    url: '/api/ai101/waitlist',
    headers: { 'content-type': 'application/json', origin: 'http://localhost' },
    payload: { firstName: 'Sam', email, brokerage: 'Northline', phone: phone ?? '', smsConsent: boxes.program ?? true, smsMarketing: boxes.marketing ?? false, smsVersion: SMS_OPTIN.version, website: '' },
  });
/** A save on /learn/account. */
const account = (consent: boolean, marketing: boolean, phone = '(801) 555-0134', cookie = pat) =>
  app.inject({ method: 'PUT', url: '/api/me/sms', headers: { cookie, 'content-type': 'application/json' }, payload: { phone, consent, marketing, version: SMS_OPTIN.version, sourceUrl: `${PAGE}?utm_source=x` } });

const db = () => testDatabase();
const messages = async () => (await db()).select().from(smsMessages).orderBy(asc(smsMessages.id));
const optOut = async (phone: string) => (await (await db()).select().from(smsOptOuts).where(eq(smsOptOuts.phone, phone)))[0];
const keywordEvents = async () => (await db()).select().from(smsKeywordEvents).orderBy(asc(smsKeywordEvents.id));
const enable = () => {
  process.env.SMS_ENABLED = 'true';
  process.env.TWILIO_ACCOUNT_SID = ACCOUNT;
  process.env.TWILIO_MESSAGING_SERVICE_SID = SERVICE;
};
const loopDeps = (at: number, log = capture()): SmsDeps => ({
  enabled: true,
  config: { accountSid: ACCOUNT, authToken: TOKEN, messagingServiceSid: SERVICE },
  log,
  now: () => at,
});
const SMS_ENV = ['SMS_ENABLED', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_MESSAGING_SERVICE_SID', 'APP_URL'] as const;

beforeAll(async () => {
  setNow(NOW);
  await testDatabase();
  app = await build({ logger: { level: 'info', stream: { write: (line: string) => void lines.push(line) } } });
});
afterAll(async () => {
  await settleSms();
  delete process.env.FIXED_NOW;
  for (const k of SMS_ENV) delete process.env[k];
  await app?.close();
});
beforeEach(async () => {
  setNow(NOW);
  for (const k of SMS_ENV) delete process.env[k];
  // Every test has the webhook's token and address; the send gate starts off, as it does in production.
  process.env.TWILIO_AUTH_TOKEN = TOKEN;
  process.env.APP_URL = APP_URL;
  twilio = fakeTwilio();
  vi.stubGlobal('fetch', twilio.fetch);
  await resetDatabase(seedProduction({ owner: { name: 'Connor Leiva', email: 'connor@amplifiedimpact.io' } }));
  await (await db()).insert(users).values([{ id: 'u-pat', email: 'pat@example.com', name: 'Pat Buyer', kind: 'learner', tier: 'team', role: 'Team Owner', status: 'active', joined: NOW, seq: 900 }]);
  pat = await app.signInAs('u-pat');
  lines = [];
});
afterEach(async () => {
  await settleSms();
  vi.unstubAllGlobals();
});

describe('the send gate: SMS_ENABLED (D-290)', () => {
  it('unset, false or anything but true: no Twilio call; the message is recorded as disabled and the log says what would have been sent', async () => {
    const values = [undefined, 'false', 'FALSE', '0', 'yes', '1'];
    for (const [i, value] of values.entries()) {
      if (value === undefined) delete process.env.SMS_ENABLED;
      else process.env.SMS_ENABLED = value;
      process.env.TWILIO_ACCOUNT_SID = ACCOUNT;
      process.env.TWILIO_MESSAGING_SERVICE_SID = SERVICE;
      expect((await waitlist(`sam${i}@example.com`, `(860) 555-010${i}`)).statusCode).toBe(201);
      await settleSms();
    }
    expect(twilio.fetch).not.toHaveBeenCalled();
    const rows = await messages();
    expect(rows).toHaveLength(values.length);
    for (const row of rows) expect(row).toMatchObject({ state: 'disabled', errorCode: 'sms-disabled', body: TEXT_PROGRAM, twilioSid: null, sentAt: null, attempts: 1 });
    const logged = lines.filter((l) => l.includes('SMS_ENABLED is not true'));
    expect(logged).toHaveLength(values.length);
    expect(logged[0]).toContain(JSON.stringify(TEXT_PROGRAM).slice(1, -1));
    expect(logged[0]).toContain('"to":"***0100"');
  });

  it('off: the consent is still stored and GoHighLevel still gets the number and the tags', async () => {
    await waitlist('sam@example.com', '(860) 555-0101', { program: true, marketing: true });
    await settleSms();
    expect(twilio.fetch).not.toHaveBeenCalled();
    expect(await (await db()).select().from(smsFormConsents)).toEqual([expect.objectContaining({ phone: '+18605550101', programConsent: true, marketingConsent: true })]);
    const crm = fakeCrm();
    expect(await runGhlSmsSync({ db: await db(), config: ghl, fetch: crm.fetch, log: capture() })).toMatchObject({ synced: 1 });
    expect(crm.tagsOf('sam@example.com')).toEqual(['sms-consent', 'sms-marketing-consent']);
  });

  it('true but Twilio not fully configured: no call; disabled as not-configured and logged as an error', async () => {
    process.env.SMS_ENABLED = 'true';
    process.env.TWILIO_ACCOUNT_SID = ACCOUNT;
    await waitlist('sam@example.com', '(860) 555-0101');
    await settleSms();
    expect(twilio.fetch).not.toHaveBeenCalled();
    expect((await messages())[0]).toMatchObject({ state: 'disabled', errorCode: 'not-configured' });
    expect(lines.some((l) => l.includes('"level":50') && l.includes('TWILIO_MESSAGING_SERVICE_SID'))).toBe(true);
  });

  it('true: one POST to the Messages API with the Messaging Service SID and never a From number; the SID and status recorded', async () => {
    enable();
    expect((await waitlist('sam@example.com', '(860) 555-0101')).statusCode).toBe(201);
    await settleSms();
    expect(twilio.requests).toHaveLength(1);
    const [req] = twilio.requests;
    expect(req!.url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${ACCOUNT}/Messages.json`);
    expect(req!.authorization).toBe(`Basic ${Buffer.from(`${ACCOUNT}:${TOKEN}`).toString('base64')}`);
    expect([...req!.form.keys()].sort()).toEqual(['Body', 'MessagingServiceSid', 'To']);
    expect(req!.form.get('MessagingServiceSid')).toBe(SERVICE);
    expect(req!.form.get('From')).toBeNull();
    expect(req!.form.get('To')).toBe('+18605550101');
    const [row] = await messages();
    expect(row).toMatchObject({
      phone: '+18605550101',
      kind: 'optin_confirmation',
      program: true,
      marketing: false,
      state: 'sent',
      twilioSid: 'SM00000000000000000000000000000001',
      twilioStatus: 'accepted',
      errorCode: null,
      attempts: 1,
      sentAt: NOW,
      sourceForm: 'ai101-waitlist',
      sourceUrl: 'http://localhost/ai101',
      consentTable: 'sms_form_consents',
    });
  });
});

describe('the exact text (D-290)', () => {
  it('box 1 only, box 2 only and both: each its own words, character for character', async () => {
    enable();
    expect(SMS_CONFIRM_PROGRAM).toBe(TEXT_PROGRAM);
    expect(SMS_CONFIRM_MARKETING).toBe(TEXT_MARKETING);
    expect(SMS_CONFIRM_BOTH).toBe(TEXT_BOTH);
    await waitlist('a@example.com', '(860) 555-0111', { program: true, marketing: false });
    await settleSms();
    await waitlist('b@example.com', '(860) 555-0112', { program: false, marketing: true });
    await settleSms();
    await waitlist('c@example.com', '(860) 555-0113', { program: true, marketing: true });
    await settleSms();
    expect(twilio.bodies()).toEqual([TEXT_PROGRAM, TEXT_MARKETING, TEXT_BOTH]);
    expect(twilio.to()).toEqual(['+18605550111', '+18605550112', '+18605550113']);
    // Plain ASCII (one GSM-7 segment set): straight apostrophes, no curly quotes.
    for (const body of twilio.bodies()) expect(body).toMatch(/^[\x20-\x7e]+$/);
    expect((await messages()).map((m) => [m.program, m.marketing, m.body])).toEqual([
      [true, false, TEXT_PROGRAM],
      [false, true, TEXT_MARKETING],
      [true, true, TEXT_BOTH],
    ]);
  });
});

describe('once per number per box (D-290)', () => {
  it('across the forms and repeat submissions: box 1 once, then box 2 alone once, then nothing more', async () => {
    enable();
    // Box 1 on /ai101, twice.
    await waitlist('pat@example.com', '(801) 555-0134');
    await settleSms();
    await waitlist('pat@example.com', '(801) 555-0134');
    await settleSms();
    expect(twilio.bodies()).toEqual([TEXT_PROGRAM]);
    expect(lines.some((l) => l.includes('already confirmed for every box ticked'))).toBe(true);
    // Both boxes on /learn/account: box 1 already confirmed, so the text is box 2's alone.
    expect((await account(true, true)).statusCode).toBe(200);
    await settleSms();
    expect(twilio.bodies()).toEqual([TEXT_PROGRAM, TEXT_MARKETING]);
    // Both again on /ai101, and the pre-checkout page's row: nothing.
    await waitlist('pat@example.com', '(801) 555-0134', { program: true, marketing: true });
    await settleSms();
    const record = smsFormRecord({ phone: '+18015550134', program: true, marketing: true }, { now: NOW, sourceUrl: 'http://localhost/offer/checkout', termsVersion: TERMS_VERSION }, SMS_FORMS.checkout);
    expect(await queueConfirmation(await db(), formConfirmation(999, record), NOW)).toEqual({ kind: 'already' });
    expect(twilio.bodies()).toEqual([TEXT_PROGRAM, TEXT_MARKETING]);
    // The learner's own row says when their confirmation went out (D-285's column).
    expect((await (await db()).select().from(smsConsents))[0]!.confirmationSentAt).toBe(NOW);
  });

  it('two submissions of one number at once send one text', async () => {
    enable();
    const [a, b] = await Promise.all([waitlist('x@example.com', '(860) 555-0121'), waitlist('y@example.com', '(860) 555-0121')]);
    expect([a.statusCode, b.statusCode]).toEqual([201, 201]);
    await settleSms();
    expect(twilio.bodies()).toEqual([TEXT_PROGRAM]);
  });

  it('the database holds the rule too: a second live message for a box already confirmed is refused', async () => {
    enable();
    await waitlist('sam@example.com', '(860) 555-0101');
    await settleSms();
    const again = { phone: '+18605550101', kind: 'optin_confirmation', program: true, marketing: false, body: TEXT_PROGRAM, state: 'pending', sourceForm: 'ai101-waitlist', createdAt: NOW };
    await expect((await db()).insert(smsMessages).values(again)).rejects.toMatchObject({ cause: { code: '23505' } });
    // Box 2 alone is a different box.
    await (await db()).insert(smsMessages).values({ ...again, program: false, marketing: true, body: TEXT_MARKETING });
  });

  it('a message that never went out holds nothing: ticked with the gate off, then on, it is sent once', async () => {
    await waitlist('sam@example.com', '(860) 555-0101');
    await settleSms();
    enable();
    await waitlist('sam@example.com', '(860) 555-0101');
    await settleSms();
    await waitlist('sam@example.com', '(860) 555-0101');
    await settleSms();
    expect(twilio.bodies()).toEqual([TEXT_PROGRAM]);
    expect((await messages()).map((m) => m.state)).toEqual(['disabled', 'sent']);
  });

  it('a 5xx is retried by the loop and sent once; a send that may have reached Twilio is never retried', async () => {
    enable();
    twilio.state.fail = 503;
    await waitlist('sam@example.com', '(860) 555-0101');
    await settleSms();
    expect((await messages())[0]).toMatchObject({ state: 'pending', attempts: 1, nextAttemptAt: NOW + SMS_BACKOFF_MS[0]!, errorCode: '20500' });
    // Not yet due.
    expect(await runSmsSender(await db(), loopDeps(NOW + 1000))).toMatchObject({ claimed: 0 });
    twilio.state.fail = 0;
    expect(await runSmsSender(await db(), loopDeps(NOW + SMS_BACKOFF_MS[0]!))).toMatchObject({ claimed: 1, sent: 1 });
    expect(await runSmsSender(await db(), loopDeps(NOW + 3_600_000))).toMatchObject({ claimed: 0 });
    expect(twilio.bodies()).toEqual([TEXT_PROGRAM, TEXT_PROGRAM]);
    expect((await messages()).map((m) => [m.state, m.attempts])).toEqual([['sent', 2]]);
    // A claim cut off mid-send (its lease ran out) is failed, never sent again.
    const [cut] = await (await db())
      .insert(smsMessages)
      .values({ phone: '+18605550199', kind: 'optin_confirmation', program: true, marketing: false, body: TEXT_PROGRAM, state: 'sending', attempts: 1, nextAttemptAt: NOW, sourceForm: 'ai101-waitlist', createdAt: NOW })
      .returning({ id: smsMessages.id });
    expect(await runSmsSender(await db(), loopDeps(NOW + 1))).toMatchObject({ interrupted: 1, claimed: 0 });
    expect((await messages()).find((m) => m.id === cut!.id)).toMatchObject({ state: 'failed', errorCode: 'interrupted' });
  });
});

describe('the delivery status callback (D-290)', () => {
  it('a signed callback moves the message forward; an out-of-order status never moves it back; an unknown SID changes nothing', async () => {
    enable();
    await waitlist('sam@example.com', '(860) 555-0101');
    await settleSms();
    const sid = 'SM00000000000000000000000000000001';
    setNow(NOW + 5000);
    expect((await status(sid, 'sent')).statusCode).toBe(200);
    expect((await messages())[0]).toMatchObject({ twilioStatus: 'sent', statusAt: NOW + 5000 });
    expect((await status(sid, 'delivered')).json()).toEqual({ received: true });
    expect((await status(sid, 'sent')).statusCode).toBe(200);
    expect((await messages())[0]).toMatchObject({ twilioStatus: 'delivered', state: 'sent' });
    expect((await status(sid, 'undelivered', { ErrorCode: '30003' })).statusCode).toBe(200);
    expect((await messages())[0]).toMatchObject({ twilioStatus: 'undelivered', errorCode: '30003' });
    expect((await status('SMnotours000000000000000000000000', 'delivered')).statusCode).toBe(200);
    expect((await messages()).map((m) => m.twilioSid)).toEqual([sid]);
  });

  it('refuses an unsigned or wrongly signed callback, and changes nothing', async () => {
    enable();
    await waitlist('sam@example.com', '(860) 555-0101');
    await settleSms();
    const fields = { MessageSid: 'SM00000000000000000000000000000001', MessageStatus: 'delivered', AccountSid: ACCOUNT };
    expect((await hook(STATUS, fields, {})).statusCode).toBe(403);
    expect((await hook(STATUS, fields, { 'x-twilio-signature': sign(STATUS, fields, 'some-other-token') })).statusCode).toBe(403);
    expect((await messages())[0]!.twilioStatus).toBe('accepted');
  });
});

describe('the X-Twilio-Signature (D-290)', () => {
  const fields = () => replyFields('+18605550101', 'STOP');

  it('missing, empty, from another token, for another address or over other fields: 403, and nothing recorded', async () => {
    const f = fields();
    const missing = await hook(INBOUND, f, {});
    expect([missing.statusCode, missing.json()]).toEqual([403, { error: 'Missing signature.' }]);
    expect((await hook(INBOUND, f, { 'x-twilio-signature': '' })).statusCode).toBe(403);
    expect((await hook(INBOUND, f, { 'x-twilio-signature': sign(INBOUND, f, 'some-other-token') })).statusCode).toBe(403);
    expect((await hook(INBOUND, f, { 'x-twilio-signature': sign('https://evil.example/api/webhooks/twilio/inbound', f) })).statusCode).toBe(403);
    expect((await hook(INBOUND, f, { 'x-twilio-signature': sign(INBOUND, { ...f, Body: 'START' }) })).statusCode).toBe(403);
    expect((await hook(INBOUND, f, { 'x-twilio-signature': sign(INBOUND, f).slice(0, -2) })).statusCode).toBe(403);
    // A JSON body is not what Twilio signs.
    const json = await app.inject({ method: 'POST', url: '/api/webhooks/twilio/inbound', payload: JSON.stringify(f), headers: { 'content-type': 'application/json', 'x-twilio-signature': sign(INBOUND, f) } });
    expect(json.statusCode).toBe(403);
    expect(await keywordEvents()).toEqual([]);
    expect(await optOut('+18605550101')).toBeUndefined();
    expect(lines.filter((l) => l.includes('refused, not signed by Twilio')).length).toBeGreaterThanOrEqual(7);
  });

  it('signed by Twilio at APP_URL: accepted, with an empty TwiML answer', async () => {
    const res = await hook(INBOUND, fields());
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/xml/);
    expect(res.body).toBe(EMPTY_TWIML);
    expect(await optOut('+18605550101')).toMatchObject({ optedOut: true });
  });

  it('signed at the address the request came in on (the proxy’s scheme and the host), with no APP_URL', async () => {
    delete process.env.APP_URL;
    const f = fields();
    const at = 'https://api.example.test/api/webhooks/twilio/inbound';
    const res = await hook(at, f, { 'x-twilio-signature': sign(at, f), host: 'api.example.test', 'x-forwarded-proto': 'https' });
    expect(res.statusCode).toBe(200);
    // Twilio's libraries also accept the URL with its default port written in.
    const g = fields();
    const withPort = await hook(at, g, { 'x-twilio-signature': sign('https://api.example.test:443/api/webhooks/twilio/inbound', g), host: 'api.example.test', 'x-forwarded-proto': 'https' });
    expect(withPort.statusCode).toBe(200);
  });

  it('no TWILIO_AUTH_TOKEN: 503, nothing read or recorded', async () => {
    delete process.env.TWILIO_AUTH_TOKEN;
    const f = fields();
    expect((await hook(INBOUND, f)).statusCode).toBe(503);
    expect((await hook(STATUS, { MessageSid: 'SM1', MessageStatus: 'sent' })).statusCode).toBe(503);
    expect(await keywordEvents()).toEqual([]);
  });

  it('the signer agrees with the algorithm written out independently, and rejects a forgery', () => {
    const f = { To: '+18015550000', From: '+18605550101', Body: 'Stop', MessageSid: 'SM123' };
    expect(twilioSignature(TOKEN, INBOUND, Object.entries(f))).toBe(sign(INBOUND, f));
    expect(verifyTwilioSignature({ authToken: TOKEN, urls: [INBOUND], params: Object.entries(f), signature: sign(INBOUND, f) })).toBe(true);
    expect(verifyTwilioSignature({ authToken: TOKEN, urls: [INBOUND], params: Object.entries(f), signature: undefined })).toBe(false);
    expect(verifyTwilioSignature({ authToken: TOKEN, urls: [INBOUND], params: Object.entries({ ...f, Body: 'Start' }), signature: sign(INBOUND, f) })).toBe(false);
  });
});

describe('STOP (D-290)', () => {
  it('each STOP word records an opt-out, whatever its case and punctuation, and gets no reply of ours', async () => {
    const words = ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'REVOKE', 'OPT OUT', 'stop', ' Stop. ', 'opt  out'];
    for (const [i, word] of words.entries()) {
      const phone = `+1860555${String(200 + i).padStart(4, '0')}`;
      const res = await reply(phone, word);
      expect([res.statusCode, res.body], word).toEqual([200, EMPTY_TWIML]);
      expect(await optOut(phone), word).toMatchObject({ optedOut: true, optedOutAt: NOW, revision: 1, ghlSyncedAt: null });
    }
    expect((await keywordEvents()).map((e) => [e.kind, e.keyword, e.outcome])).toEqual([
      ['stop', 'STOP', 'opted_out'],
      ['stop', 'STOPALL', 'opted_out'],
      ['stop', 'UNSUBSCRIBE', 'opted_out'],
      ['stop', 'CANCEL', 'opted_out'],
      ['stop', 'END', 'opted_out'],
      ['stop', 'QUIT', 'opted_out'],
      ['stop', 'REVOKE', 'opted_out'],
      ['stop', 'OPT OUT', 'opted_out'],
      ['stop', 'STOP', 'opted_out'],
      ['stop', 'STOP', 'opted_out'],
      ['stop', 'OPT OUT', 'opted_out'],
    ]);
    // Twilio's Advanced Opt-Out answers; the app sends nothing.
    expect(twilio.fetch).not.toHaveBeenCalled();
  });

  it('Advanced Opt-Out’s OptOutType STOP counts for a keyword of its own; HELP and anything else record nothing', async () => {
    expect((await reply('+18605550301', 'ARRET', { OptOutType: 'STOP' })).body).toBe(EMPTY_TWIML);
    expect(await optOut('+18605550301')).toMatchObject({ optedOut: true, optOutKeyword: 'STOP' });
    for (const body of ['HELP', 'INFO', 'thanks!', 'stop please', 'yes I want offers', '']) {
      const res = await reply('+18605550302', body, body === 'HELP' ? { OptOutType: 'HELP' } : {});
      expect([res.statusCode, res.body], body).toEqual([200, EMPTY_TWIML]);
    }
    expect(await optOut('+18605550302')).toBeUndefined();
    expect(await keywordEvents()).toHaveLength(1);
    expect(twilio.fetch).not.toHaveBeenCalled();
  });

  it('the same reply delivered twice (one MessageSid) is recorded once', async () => {
    const f = replyFields('+18605550101', 'STOP');
    expect((await hook(INBOUND, f)).statusCode).toBe(200);
    expect((await hook(INBOUND, f)).statusCode).toBe(200);
    expect(await keywordEvents()).toHaveLength(1);
    expect(await optOut('+18605550101')).toMatchObject({ revision: 1 });
  });

  it('stops every further send, of both kinds: what is waiting is suppressed, and a box ticked later sends nothing', async () => {
    enable();
    twilio.state.fail = 503;
    await waitlist('sam@example.com', '(860) 555-0101');
    await settleSms();
    expect((await messages())[0]).toMatchObject({ state: 'pending' });
    const res = await reply('+18605550101', 'STOP');
    expect(res.statusCode).toBe(200);
    expect((await messages())[0]).toMatchObject({ state: 'suppressed', errorCode: 'opted-out' });
    twilio.state.fail = 0;
    const before = twilio.requests.length;
    expect(await runSmsSender(await db(), loopDeps(NOW + 3_600_000))).toMatchObject({ claimed: 0 });
    // Box 2 ticked after the STOP: the consent is stored, the text is not sent.
    await waitlist('sam@example.com', '(860) 555-0101', { program: false, marketing: true });
    await settleSms();
    expect(twilio.requests.length).toBe(before);
    expect((await messages()).map((m) => [m.marketing, m.state, m.errorCode])).toEqual([
      [false, 'suppressed', 'opted-out'],
      [true, 'suppressed', 'opted-out'],
    ]);
    expect((await (await db()).select().from(smsFormConsents)).map((r) => r.marketingConsent)).toEqual([false, true]);
    expect(lines.some((l) => l.includes('replied STOP and has not replied START'))).toBe(true);
  });

  it('GoHighLevel: `sms-optout` and SMS DND on the contact in Amplified Impact’s location, contacts only, by email', async () => {
    await waitlist('sam@example.com', '(860) 555-0101', { program: true, marketing: true });
    await reply('+18605550101', 'STOP');
    const crm = fakeCrm();
    const run = await runGhlSmsSync({ db: await db(), config: ghl, fetch: crm.fetch, log: capture() });
    expect(run).toMatchObject({ ran: true, failed: 0 });
    expect(crm.tagsOf('sam@example.com')).toEqual(expect.arrayContaining(['sms-optout', 'sms-consent', 'sms-marketing-consent']));
    expect(crm.dndOf('sam@example.com')).toBe('active');
    // Contacts only: no workflow, opportunity or campaign call, and the opt-out upsert carries the email, never the number.
    expect(crm.calls.every((c) => c.path.startsWith('/contacts/'))).toBe(true);
    const optOutUpserts = crm.calls.filter((c) => c.path === '/contacts/upsert' && !('phone' in (c.body ?? {})));
    expect(optOutUpserts.length).toBeGreaterThan(0);
    for (const c of crm.calls.filter((x) => x.path === '/contacts/upsert')) expect(c.body).toMatchObject({ locationId: SMS_GHL_LOCATION });
    expect(await optOut('+18605550101')).toMatchObject({ ghlSyncedAt: NOW, ghlError: null });
    // Synced: the next pass sends nothing more.
    const again = fakeCrm();
    await runGhlSmsSync({ db: await db(), config: ghl, fetch: again.fetch, log: capture() });
    expect(again.calls).toEqual([]);
  });

  it('never writes to any other GHL location, the other brand’s above all', async () => {
    await waitlist('sam@example.com', '(860) 555-0101');
    await reply('+18605550101', 'STOP');
    for (const locationId of ['4l4e5c7LuLR87EdUv2QK', 'someOtherLocation123']) {
      const crm = fakeCrm();
      expect(await runGhlSmsSync({ db: await db(), config: { ...ghl, locationId }, fetch: crm.fetch, log: capture() })).toMatchObject({ ran: false });
      expect(crm.calls).toEqual([]);
    }
    expect(await optOut('+18605550101')).toMatchObject({ ghlSyncedAt: null });
  });
});

describe('START (D-290)', () => {
  it('with a consent on record: `sms-optout` and DND come off, and texts resume for the kinds it consented to, only', async () => {
    enable();
    // Box 1 only, on /ai101; the first try fails, and a STOP arrives before the retry.
    twilio.state.fail = 503;
    await waitlist('sam@example.com', '(860) 555-0101');
    await settleSms();
    twilio.state.fail = 0;
    await reply('+18605550101', 'STOP');
    const crm = fakeCrm();
    await runGhlSmsSync({ db: await db(), config: ghl, fetch: crm.fetch, log: capture() });
    expect([crm.tagsOf('sam@example.com').includes('sms-optout'), crm.dndOf('sam@example.com')]).toEqual([true, 'active']);

    setNow(NOW + 60_000);
    for (const word of ['START', 'yes', 'Unstop']) expect((await reply('+18605550101', word)).body).toBe(EMPTY_TWIML);
    expect(await optOut('+18605550101')).toMatchObject({ optedOut: false, optedInAt: NOW + 60_000, optInKeyword: 'UNSTOP', ghlSyncedAt: null });
    expect((await keywordEvents()).map((e) => [e.kind, e.keyword, e.outcome])).toEqual([
      ['stop', 'STOP', 'opted_out'],
      ['start', 'START', 'opted_in'],
      ['start', 'YES', 'opted_in'],
      ['start', 'UNSTOP', 'opted_in'],
    ]);
    await runGhlSmsSync({ db: await db(), config: ghl, fetch: crm.fetch, log: capture() });
    expect(crm.tagsOf('sam@example.com')).not.toContain('sms-optout');
    expect(crm.tagsOf('sam@example.com')).toContain('sms-consent');
    expect(crm.dndOf('sam@example.com')).toBe('inactive');
    expect(crm.calls.filter((c) => c.method === 'DELETE').map((c) => c.body)).toEqual([{ tags: ['sms-optout'] }]);

    // Box 1's texts resume: the confirmation the STOP held back can go out once box 1 is ticked again.
    await waitlist('sam@example.com', '(860) 555-0101');
    await settleSms();
    expect(twilio.bodies().at(-1)).toBe(TEXT_PROGRAM);
    // Box 2 was never consented to: a text of that kind is held at the door.
    await (await db()).insert(smsMessages).values({ phone: '+18605550101', kind: 'optin_confirmation', program: false, marketing: true, body: TEXT_MARKETING, state: 'pending', sourceForm: 'ai101-waitlist', createdAt: NOW });
    const sent = twilio.requests.length;
    expect(await runSmsSender(await db(), loopDeps(NOW + 120_000))).toMatchObject({ claimed: 1, suppressed: 1, sent: 0 });
    expect(twilio.requests.length).toBe(sent);
    expect((await messages()).at(-1)).toMatchObject({ state: 'suppressed', errorCode: 'no-consent' });
    // Ticking box 2 is that consent, and its text goes out.
    await waitlist('sam@example.com', '(860) 555-0101', { program: false, marketing: true });
    await settleSms();
    expect(twilio.bodies().at(-1)).toBe(TEXT_MARKETING);
  });

  it('consent only: a START from a number with no consent on record changes nothing and touches no contact', async () => {
    // Never seen.
    expect((await reply('+18605550401', 'START')).body).toBe(EMPTY_TWIML);
    expect(await optOut('+18605550401')).toBeUndefined();
    // Gave a number on the form but ticked neither box, then replied STOP, then START.
    await waitlist('sam@example.com', '(860) 555-0402', { program: false, marketing: false });
    await reply('+18605550402', 'STOP');
    setNow(NOW + 60_000);
    await reply('+18605550402', 'START');
    expect(await optOut('+18605550402')).toMatchObject({ optedOut: true, optedOutAt: NOW, optedInAt: null, revision: 1 });
    // A learner who ticked box 1 on /learn/account and unticked it again.
    await account(true, false, '(801) 555-0134');
    await account(false, false, '(801) 555-0134');
    await reply('+18015550134', 'YES');
    expect(await optOut('+18015550134')).toBeUndefined();
    expect((await keywordEvents()).map((e) => [e.phone.slice(-4), e.kind, e.outcome])).toEqual([
      ['0401', 'start', 'no_consent'],
      ['0402', 'stop', 'opted_out'],
      ['0402', 'start', 'no_consent'],
      ['0134', 'start', 'no_consent'],
    ]);
    // GoHighLevel: the STOP's tag and DND, and nothing from either START.
    const crm = fakeCrm();
    await runGhlSmsSync({ db: await db(), config: ghl, fetch: crm.fetch, log: capture() });
    expect(crm.dndOf('sam@example.com')).toBe('active');
    expect(crm.tagsOf('sam@example.com')).toContain('sms-optout');
    expect(crm.calls.some((c) => c.method === 'DELETE' && JSON.stringify(c.body).includes('sms-optout'))).toBe(false);
    expect(crm.dndOf('pat@example.com')).toBeUndefined();
  });
});

describe('an unticked box is never an opt-out (D-290)', () => {
  it('a public form with both boxes unticked: no text, no opt-out, no `sms-optout`, no DND', async () => {
    enable();
    await waitlist('sam@example.com', '(860) 555-0101', { program: false, marketing: false });
    await settleSms();
    expect(twilio.fetch).not.toHaveBeenCalled();
    expect(await messages()).toEqual([]);
    expect(await (await db()).select().from(smsOptOuts)).toEqual([]);
    const crm = fakeCrm();
    await runGhlSmsSync({ db: await db(), config: ghl, fetch: crm.fetch, log: capture() });
    expect(crm.calls.some((c) => JSON.stringify(c.body ?? {}).includes('sms-optout') || JSON.stringify(c.body ?? {}).includes('dndSettings'))).toBe(false);
  });

  it('/learn/account: unticking a box withdraws that box alone, never opts the number out, and the other box’s texts go on', async () => {
    enable();
    await account(true, true);
    await settleSms();
    expect(twilio.bodies()).toEqual([TEXT_BOTH]);
    // Box 2 unticked, then both.
    expect((await account(true, false)).statusCode).toBe(200);
    expect((await account(false, false)).statusCode).toBe(200);
    await settleSms();
    expect(await (await db()).select().from(smsOptOuts)).toEqual([]);
    expect(await keywordEvents()).toEqual([]);
    const crm = fakeCrm();
    await runGhlSmsSync({ db: await db(), config: ghl, fetch: crm.fetch, log: capture() });
    expect(crm.tagsOf('pat@example.com')).not.toContain('sms-optout');
    expect(crm.dndOf('pat@example.com')).toBeUndefined();
    expect(crm.calls.some((c) => JSON.stringify(c.body ?? {}).includes('dndSettings'))).toBe(false);
    // Ticked again: already confirmed for both, so nothing new is sent, and nothing holds the number back.
    await account(true, false);
    await settleSms();
    expect(twilio.bodies()).toEqual([TEXT_BOTH]);
    expect((await messages()).map((m) => m.state)).toEqual(['sent']);
  });
});

describe('the source page on every consent row (D-290)', () => {
  it('/ai101 and /learn/account record the page (origin and path) on the consent row and on its text', async () => {
    await waitlist('sam@example.com', '(860) 555-0101', { program: true, marketing: true });
    await account(true, true);
    await settleSms();
    const [form] = await (await db()).select().from(smsFormConsents);
    expect(form).toMatchObject({ sourceForm: 'ai101-waitlist', sourceUrl: 'http://localhost/ai101' });
    const [own] = await (await db()).select().from(smsConsents);
    expect(own).toMatchObject({ sourceForm: 'learn-account-profile', sourceUrl: PAGE, marketingSourceForm: 'learn-account-profile', marketingSourceUrl: PAGE });
    expect((await messages()).map((m) => [m.sourceForm, m.sourceUrl, m.consentTable, m.consentId])).toEqual([
      ['ai101-waitlist', 'http://localhost/ai101', 'sms_form_consents', String(form!.id)],
      ['learn-account-profile', PAGE, 'sms_consents', 'u-pat'],
    ]);
  });
});

describe('privacy (D-290)', () => {
  it('no log line carries a whole number, the Auth Token or the Basic credentials', async () => {
    enable();
    await waitlist('sam@example.com', '(860) 555-0101');
    await settleSms();
    twilio.state.fail = 400;
    await account(true, true, '(860) 555-0102');
    await settleSms();
    await status('SM00000000000000000000000000000001', 'delivered');
    await reply('+18605550101', 'STOP');
    await reply('+18605550101', 'START');
    await hook(INBOUND, replyFields('+18605550101', 'STOP'), { 'x-twilio-signature': 'forged' });
    process.env.SMS_ENABLED = 'false';
    await waitlist('kim@example.com', '(860) 555-0103');
    await settleSms();
    const all = lines.join('\n');
    expect(all).toContain('***0101');
    for (const secret of ['8605550101', '8605550102', '8605550103', '555-0101', TOKEN, Buffer.from(`${ACCOUNT}:${TOKEN}`).toString('base64')]) {
      expect(all, secret).not.toContain(secret);
    }
  });
});
