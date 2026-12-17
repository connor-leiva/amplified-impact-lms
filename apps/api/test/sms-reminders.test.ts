// Session reminder texts. An Owner or an Admin schedules one. At the scheduled time the SMS loop
// queues one row per learner who opted in to session texts and sends it through the same door as the
// opt-in confirmation: STOP, missing consent, SMS_ENABLED and Twilio config. A reminder is sent at
// most once per learner, including when the pass runs again.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { fifteenReminderBody, morningReminderBody, morningSendAt, reminderBodyForRecipient, sessionJoinLink } from '@ai/core';
import { signJoinToken } from '../src/join/token';
import { SMS_FORMS, SMS_OPTIN } from '@ai/core/sms-consent';
import { seedProduction } from '@ai/core/seed/curriculum';
import { build } from '../src/app';
import type { App } from '../src/app';
import { accounts, auditLog, cohorts, plans, sessions, smsConsents, smsFormConsents, smsMessages, smsOptOuts, smsSessionReminders, teams, users } from '../src/db/schema';
import { runSmsPass } from '../src/jobs/sms-sender';
import { envSmsDeps } from '../src/sms/messages';
import type { SmsLog } from '../src/sms/messages';
import { SMS_REMINDER_LATE_MS, enqueueDueReminders } from '../src/sms/reminders';
import { resetDatabase, testDatabase } from './helpers';

const START = Date.parse('2026-12-16T12:00:00-07:00');
const NOW = Date.parse('2026-12-16T15:00:00Z');
const MORNING = morningReminderBody('Chief Of Staff Live Build', START, 's-cos');
const FIFTEEN = fifteenReminderBody('Connor', 's-cos');
const personal = (body: string, userId: string): string => reminderBodyForRecipient(body, 's-cos', signJoinToken('s-cos', userId)!);
const ACCOUNT = 'ACplaceholderaccount';
const SERVICE = 'MGplaceholderservice';
const TOKEN = 'placeholder-twilio-auth-token';
const SMS_ENV = ['SMS_ENABLED', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_MESSAGING_SERVICE_SID'] as const;

let app: App;
let owner = '';
let admin = '';
let instructor = '';
let learner = '';
let cohortId = '';

const setNow = (ms: number) => void (process.env.FIXED_NOW = new Date(ms).toISOString());
const db = () => testDatabase();
const JSON_HDR = { 'content-type': 'application/json' };
const post = (cookie: string, url: string, payload: object) => app.inject({ method: 'POST', url, headers: { cookie, ...JSON_HDR }, payload });

function capture(): SmsLog & { lines: string[] } {
  const lines: string[] = [];
  const push = (level: string) => (o: object, m: string) => void lines.push(`${level} ${m} ${JSON.stringify(o)}`);
  return { lines, info: push('info'), warn: push('warn'), error: push('error') };
}

function fakeTwilio() {
  const requests: { to: string | null; body: string | null }[] = [];
  let n = 0;
  const fetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const form = new URLSearchParams(String(init?.body ?? ''));
    requests.push({ to: form.get('To'), body: form.get('Body') });
    n += 1;
    return new Response(JSON.stringify({ sid: `SM${String(n).padStart(32, '0')}`, status: 'accepted' }), { status: 201 });
  });
  return { fetch, requests };
}

async function optIn(userId: string, phone: string) {
  await (await db()).insert(smsConsents).values({
    userId,
    phone,
    smsConsent: true,
    consentAt: NOW,
    consentText: SMS_OPTIN.program,
    consentTextVersion: SMS_OPTIN.version,
    termsVersion: '2026-12-04',
    sourceForm: SMS_FORMS.learnAccount,
    sourceUrl: 'https://learn.amplifiedimpact.io/learn/account',
    updatedAt: NOW,
    revision: 1,
  });
}

beforeAll(async () => {
  setNow(NOW);
  await testDatabase();
  app = await build({ logger: false });
});
afterAll(async () => {
  delete process.env.FIXED_NOW;
  for (const k of SMS_ENV) delete process.env[k];
  await app?.close();
});
beforeEach(async () => {
  setNow(NOW);
  for (const k of SMS_ENV) delete process.env[k];
  vi.unstubAllGlobals();
  await resetDatabase(seedProduction({ owner: { name: 'Connor Leiva', email: 'connor@amplifiedimpact.io' } }));
  const handle = await db();
  const [cohort] = await handle.select({ id: cohorts.id }).from(cohorts).limit(1);
  cohortId = cohort!.id;
  await handle.insert(sessions).values({ id: 's-cos', cohortId, n: 90, title: 'Chief Of Staff Live Build', start: START, mins: 90, zoom: 'https://zoom.us/j/100' });
  await handle.insert(cohorts).values({ id: 'cohort_b', name: 'Other', start: NOW, end: NOW + 86_400_000, status: 'live', capacity: 20, cadence: 'weekly' });
  await handle.insert(users).values([
    { id: 'u_yes', email: 'yes@example.test', name: 'Yes Learner', kind: 'learner', tier: 'team', role: 'Team Owner', teamId: 't_sms', cohortId, status: 'active', joined: NOW, seq: 50 },
    { id: 'u_stop', email: 'stop@example.test', name: 'Stop Learner', kind: 'learner', tier: 'team', role: 'Agent', teamId: 't_sms', cohortId, status: 'active', joined: NOW, seq: 51 },
    { id: 'u_none', email: 'none@example.test', name: 'No Consent', kind: 'learner', tier: 'team', role: 'Agent', teamId: 't_sms', cohortId, status: 'active', joined: NOW, seq: 52 },
    { id: 'u_form', email: 'form@example.test', name: 'Form Consent', kind: 'learner', tier: 'team', role: 'Agent', teamId: 't_sms', cohortId, status: 'active', joined: NOW, seq: 53 },
    { id: 'u_test', email: 'test@example.test', name: 'Test Learner', kind: 'learner', tier: 'team', role: 'Agent', teamId: 't_sms', cohortId, status: 'active', joined: NOW, isTest: true, seq: 54 },
    { id: 'u_other', email: 'other@example.test', name: 'Other Cohort', kind: 'learner', tier: 'team', role: 'Team Owner', teamId: 't_other', cohortId: 'cohort_b', status: 'active', joined: NOW, seq: 55 },
    { id: 'u_drop', email: 'drop@example.test', name: 'Drops Consent', kind: 'learner', tier: 'team', role: 'Agent', teamId: 't_sms', cohortId, status: 'active', joined: NOW, seq: 56 },
    { id: 'st_admin', email: 'admin@example.test', name: 'Dana Admin', kind: 'staff', staffRole: 'Admin', seq: 80 },
    { id: 'st_instructor', email: 'inst@example.test', name: 'Indy Instructor', kind: 'staff', staffRole: 'Instructor', seq: 81 },
  ]);
  await handle.insert(teams).values([
    { id: 't_sms', name: 'SMS Team', ownerId: 'u_yes', seats: 8, seq: 50 },
    { id: 't_other', name: 'Other Team', ownerId: 'u_other', seats: 2, seq: 51 },
  ]);
  await handle.insert(accounts).values([
    { id: 'a_sms', teamId: 't_sms', ownerUserId: 'u_yes', ownerEmail: 'yes@example.test', name: 'SMS Team', createdAt: NOW },
    { id: 'a_other', teamId: 't_other', ownerUserId: 'u_other', ownerEmail: 'other@example.test', name: 'Other Team', createdAt: NOW },
  ]);
  await handle.insert(plans).values([
    { id: 'p_sms', accountId: 'a_sms', kind: 'cohort', option: 'full', seats: 8, cohortId, status: 'active', startsAt: START, orderId: 'o_sms', createdAt: NOW },
    { id: 'p_other', accountId: 'a_other', kind: 'cohort', option: 'full', seats: 2, cohortId: 'cohort_b', status: 'active', startsAt: START, orderId: 'o_other', createdAt: NOW },
  ]);
  await optIn('u_yes', '+18015550101');
  await optIn('u_stop', '+18015550102');
  await optIn('u_test', '+18015550109');
  await optIn('u_other', '+18015550108');
  await optIn('u_drop', '+18015550106');
  await handle.insert(smsFormConsents).values({
    email: 'form@example.test',
    phone: '+18015550104',
    programConsent: true,
    marketingConsent: false,
    programConsentText: SMS_OPTIN.program,
    consentAt: NOW,
    consentTextVersion: SMS_OPTIN.version,
    sourceForm: SMS_FORMS.ai101Waitlist,
    sourceUrl: 'https://learn.amplifiedimpact.io/ai101',
  });
  owner = await app.signInAs('st_owner');
  admin = await app.signInAs('st_admin');
  instructor = await app.signInAs('st_instructor');
  learner = await app.signInAs('u_yes');
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const path = () => `/api/admin/cohorts/${cohortId}/sms-reminders`;

describe('scheduling a session reminder text', () => {
  it('lets an Owner schedule the morning text and an Admin the 15-minute text, and stores the message as written', async () => {
    const handle = await db();
    const morning = await post(owner, path(), { sessionId: 's-cos', body: `  ${MORNING}  `, sendAt: morningSendAt(START) });
    expect(morning.statusCode).toBe(201);
    expect(morning.json()).toMatchObject({ sessionId: 's-cos', sessionTitle: 'Chief Of Staff Live Build', body: MORNING, status: 'scheduled', sendAt: morningSendAt(START) });
    setNow(NOW + 1);
    const fifteenAt = Date.parse('2026-12-16T12:45:00-06:00');
    const fifteen = await post(admin, path(), { sessionId: 's-cos', body: FIFTEEN, sendAt: fifteenAt });
    expect(fifteen.statusCode).toBe(201);
    expect(fifteen.json()).toMatchObject({ body: FIFTEEN, sendAt: fifteenAt, status: 'scheduled' });

    const listed = await app.inject({ method: 'GET', url: path(), headers: { cookie: owner } });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().reminders.map((r: { body: string }) => r.body)).toEqual([MORNING, FIFTEEN]);

    const audits = await handle.select().from(auditLog).where(eq(auditLog.action, 'sms.reminder_schedule')).orderBy(asc(auditLog.id));
    expect(audits.map((r) => [r.outcome, r.actorRole, r.targetLabel])).toEqual([
      ['ok', 'Owner', 'Chief Of Staff Live Build'],
      ['ok', 'Admin', 'Chief Of Staff Live Build'],
    ]);
    expect(audits[0]?.after).toMatchObject({ sessionId: 's-cos', body: MORNING });
    expect(JSON.stringify(audits)).not.toContain('+18015550101');
  });

  it('refuses an Instructor, a learner, a past time, a dash, and a session from another cohort', async () => {
    const handle = await db();
    const denied = await post(instructor, path(), { sessionId: 's-cos', body: MORNING, sendAt: morningSendAt(START) });
    expect(denied.statusCode).toBe(403);
    expect((await post(learner, path(), { sessionId: 's-cos', body: MORNING, sendAt: morningSendAt(START) })).statusCode).toBe(403);
    expect((await post(owner, path(), { sessionId: 's-cos', body: MORNING, sendAt: NOW - 120_000 })).statusCode).toBe(422);
    expect((await post(owner, path(), { sessionId: 's-cos', body: 'See you there — Connor', sendAt: morningSendAt(START) })).json().error).toMatch(/dash/);
    await handle.insert(sessions).values({ id: 's-other', cohortId: 'cohort_b', n: 1, title: 'Other', start: START, mins: 60, zoom: 'https://zoom.us/j/2' });
    expect((await post(owner, path(), { sessionId: 's-other', body: MORNING, sendAt: morningSendAt(START) })).statusCode).toBe(422);
    expect(await handle.select().from(smsSessionReminders)).toEqual([]);
    const audits = await handle.select().from(auditLog).where(eq(auditLog.action, 'sms.reminder_schedule'));
    expect(audits).toEqual([expect.objectContaining({ outcome: 'denied', actorRole: 'Instructor' })]);
  });

  it('cancels a scheduled text once, and records it', async () => {
    const handle = await db();
    const created = await post(owner, path(), { sessionId: 's-cos', body: MORNING, sendAt: morningSendAt(START) });
    const id = created.json().id as string;
    const cancelled = await post(owner, `${path()}/${id}/cancel`, {});
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json()).toMatchObject({ status: 'cancelled' });
    expect((await post(owner, `${path()}/${id}/cancel`, {})).statusCode).toBe(409);
    expect((await post(instructor, `${path()}/${id}/cancel`, {})).statusCode).toBe(403);
    const audits = await handle.select().from(auditLog).where(eq(auditLog.action, 'sms.reminder_cancel')).orderBy(asc(auditLog.id));
    expect(audits.map((r) => r.outcome)).toEqual(['ok', 'denied']);
    expect(audits[0]).toMatchObject({ before: { status: 'scheduled', body: MORNING }, after: { status: 'cancelled' }, targetId: id });
  });
});

describe('sending a due reminder', () => {
  async function schedule(body: string, sendAt: number) {
    const res = await post(owner, path(), { sessionId: 's-cos', body, sendAt });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  function enable() {
    process.env.SMS_ENABLED = 'true';
    process.env.TWILIO_ACCOUNT_SID = ACCOUNT;
    process.env.TWILIO_AUTH_TOKEN = TOKEN;
    process.env.TWILIO_MESSAGING_SERVICE_SID = SERVICE;
  }

  it('sends at the due time to opted-in learners, skips STOP, and does not send twice', async () => {
    const handle = await db();
    await handle.insert(smsOptOuts).values({ phone: '+18015550102', optedOut: true, optedOutAt: NOW, updatedAt: NOW });
    const id = await schedule(MORNING, morningSendAt(START));
    setNow(morningSendAt(START));
    enable();
    const twilio = fakeTwilio();
    vi.stubGlobal('fetch', twilio.fetch);
    const log = capture();
    const first = await runSmsPass(await db(), envSmsDeps(log));
    expect(first.reminders).toBe(1);
    expect(first.sent).toBe(3);
    expect(first.suppressed).toBe(1);
    expect(twilio.requests.map((r) => r.to).sort()).toEqual(['+18015550101', '+18015550104', '+18015550106']);

    const rows = await handle.select().from(smsMessages).orderBy(asc(smsMessages.userId));
    expect(rows.map((r) => [r.userId, r.state, r.errorCode])).toEqual([
      ['u_drop', 'sent', null],
      ['u_form', 'sent', null],
      ['u_stop', 'suppressed', 'opted-out'],
      ['u_yes', 'sent', null],
    ]);
    expect(rows.every((r) => r.kind === 'session_reminder' && r.program === true && r.marketing === false && r.reminderId === id && r.body === personal(MORNING, r.userId!))).toBe(true);
    const byPhone = new Map(rows.map((r) => [r.phone, r.body]));
    expect(twilio.requests.every((r) => r.body === byPhone.get(r.to!))).toBe(true);
    expect(new Set(rows.map((r) => r.body)).size).toBe(rows.length);

    const again = await runSmsPass(await db(), envSmsDeps(log));
    expect(again).toMatchObject({ reminders: 0, claimed: 0, sent: 0 });
    expect(twilio.fetch).toHaveBeenCalledTimes(3);
    expect(await handle.select().from(smsMessages)).toHaveLength(4);
    expect((await handle.select().from(smsSessionReminders))[0]).toMatchObject({ status: 'queued' });
  });

  it('suppresses a learner who drops consent after the text is queued, and does not queue someone with no consent', async () => {
    const handle = await db();
    await schedule(FIFTEEN, morningSendAt(START));
    setNow(morningSendAt(START));
    const log = capture();
    expect(await enqueueDueReminders(await db(), morningSendAt(START), log)).toMatchObject({ reminders: 1, messages: 4 });
    expect(await enqueueDueReminders(await db(), morningSendAt(START), log)).toMatchObject({ reminders: 0, messages: 0 });
    await handle.update(smsConsents).set({ smsConsent: false, optedOutAt: morningSendAt(START) }).where(eq(smsConsents.userId, 'u_drop'));
    enable();
    const twilio = fakeTwilio();
    vi.stubGlobal('fetch', twilio.fetch);
    const run = await runSmsPass(await db(), envSmsDeps(log));
    expect(run.reminders).toBe(0);
    expect(run.suppressed).toBe(1);
    const dropped = (await handle.select().from(smsMessages).where(eq(smsMessages.userId, 'u_drop')))[0];
    expect(dropped).toMatchObject({ state: 'suppressed', errorCode: 'no-consent' });
    expect(twilio.requests.map((r) => r.to)).not.toContain('+18015550106');
    expect(await handle.select({ userId: smsMessages.userId }).from(smsMessages).where(eq(smsMessages.userId, 'u_none'))).toEqual([]);
  });

  it('with SMS_ENABLED false, logs the message and does not call Twilio, and does not try again', async () => {
    const handle = await db();
    await schedule(MORNING, morningSendAt(START));
    setNow(morningSendAt(START));
    process.env.SMS_ENABLED = 'false';
    process.env.TWILIO_ACCOUNT_SID = ACCOUNT;
    process.env.TWILIO_AUTH_TOKEN = TOKEN;
    process.env.TWILIO_MESSAGING_SERVICE_SID = SERVICE;
    const twilio = fakeTwilio();
    vi.stubGlobal('fetch', twilio.fetch);
    const log = capture();
    const run = await runSmsPass(await db(), envSmsDeps(log));
    expect(run.disabled).toBeGreaterThan(0);
    expect(run.sent).toBe(0);
    expect(twilio.fetch).not.toHaveBeenCalled();
    const rows = await handle.select().from(smsMessages);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row).toMatchObject({ state: 'disabled', errorCode: 'sms-disabled', body: personal(MORNING, row.userId!), twilioSid: null });
    const logged = log.lines.filter((l) => l.includes('SMS_ENABLED is not true'));
    expect(logged.length).toBe(rows.length);
    expect(logged[0]).toContain(sessionJoinLink('s-cos'));
    expect(logged[0]).toContain('?t=');
    expect(logged.join('\n')).not.toContain('+18015550101');
    expect(logged.some((l) => l.includes('***0101'))).toBe(true);
    const again = await runSmsPass(await db(), envSmsDeps(log));
    expect(again).toMatchObject({ reminders: 0, claimed: 0, sent: 0, disabled: 0 });
    expect(await handle.select().from(smsMessages)).toHaveLength(rows.length);
    expect(twilio.fetch).not.toHaveBeenCalled();
  });

  it('with SMS_ENABLED true and Twilio not configured, logs an error and does not call Twilio', async () => {
    await schedule(MORNING, morningSendAt(START));
    setNow(morningSendAt(START));
    process.env.SMS_ENABLED = 'true';
    const twilio = fakeTwilio();
    vi.stubGlobal('fetch', twilio.fetch);
    const log = capture();
    const run = await runSmsPass(await db(), envSmsDeps(log));
    expect(run.disabled).toBeGreaterThan(0);
    expect(run.sent).toBe(0);
    expect(twilio.fetch).not.toHaveBeenCalled();
    const rows = await (await db()).select().from(smsMessages);
    for (const row of rows) expect(row).toMatchObject({ state: 'disabled', errorCode: 'not-configured' });
    expect(log.lines.some((l) => l.startsWith('error') && l.includes('TWILIO_ACCOUNT_SID') && l.includes(sessionJoinLink('s-cos')) && l.includes('?t='))).toBe(true);
    expect(log.lines.join('\n')).not.toContain(TOKEN);
  });

  it('does not send a reminder more than 10 minutes late, and still sends one that is exactly 10 minutes late', async () => {
    const handle = await db();
    const onTime = await schedule(MORNING, morningSendAt(START));
    setNow(morningSendAt(START) + SMS_REMINDER_LATE_MS);
    enable();
    const twilio = fakeTwilio();
    vi.stubGlobal('fetch', twilio.fetch);
    const log = capture();
    const boundary = await runSmsPass(await db(), envSmsDeps(log));
    expect(boundary.missed).toBe(0);
    expect(boundary.sent).toBeGreaterThan(0);
    expect((await handle.select().from(smsSessionReminders).where(eq(smsSessionReminders.id, onTime)))[0]?.status).toBe('queued');
    const calls = twilio.requests.length;

    const lateAt = morningSendAt(START) + 60 * 60_000;
    const late = await schedule(FIFTEEN, lateAt);
    setNow(lateAt + SMS_REMINDER_LATE_MS + 1);
    const missed = await runSmsPass(await db(), envSmsDeps(log));
    expect(missed).toMatchObject({ missed: 1, reminders: 0, sent: 0 });
    expect(twilio.requests).toHaveLength(calls);
    expect(await handle.select().from(smsMessages).where(eq(smsMessages.reminderId, late))).toEqual([]);
    expect((await handle.select().from(smsSessionReminders).where(eq(smsSessionReminders.id, late)))[0]?.status).toBe('missed');
    const audits = await handle.select().from(auditLog).where(eq(auditLog.action, 'sms.reminder_missed'));
    expect(audits).toEqual([expect.objectContaining({ outcome: 'ok', actorSource: 'system', actorRole: 'sms-sender', targetId: late, targetLabel: 'Chief Of Staff Live Build' })]);
    expect(log.lines.some((l) => l.includes('more than 10 minutes past its time'))).toBe(true);
    const again = await runSmsPass(await db(), envSmsDeps(log));
    expect(again).toMatchObject({ missed: 0, reminders: 0, sent: 0 });
    expect(twilio.requests).toHaveLength(calls);
  });
});
