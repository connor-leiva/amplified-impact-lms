// D-288: the SMS tick-rate report, `GET /api/console/sms/opt-ins`, against a real Postgres. Each box's count and rate
// by form and wording version, from the public forms' submissions (`sms_form_consents`) and /learn/account's learners
// as they stand now (`sms_consents`, test accounts left out). Who may read it is `console-authz.test.ts`'s matrix.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedProduction } from '@ai/core/seed/curriculum';
import { SMS_FORMS, SMS_OPTIN, SMS_OPTIN_V1, smsFormRecord } from '@ai/core/sms-consent';
import type { SmsTickReport } from '@ai/core/sms-report';
import { build } from '../src/app';
import type { App } from '../src/app';
import { smsConsents, smsFormConsents, users } from '../src/db/schema';
import { TERMS_VERSION } from '../src/routes/ai101';
import { resetDatabase, testDatabase } from './helpers';

const NOW = Date.parse('2026-12-05T17:00:00Z');
const PAGE = 'http://localhost/learn/account';
const URL = '/api/console/sms/opt-ins';

let app: App;

const form = (
  source: (typeof SMS_FORMS)['ai101Waitlist' | 'checkout'],
  phone: string | null,
  program: boolean,
  marketing: boolean,
  i: number,
  orderId: string | null = null,
  checkout: { cart?: string; session?: string | null } = {},
) => ({
  ...smsFormRecord({ phone, program, marketing }, { now: NOW, sourceUrl: 'http://localhost/x', termsVersion: TERMS_VERSION }, source),
  email: `p${i}@example.com`,
  name: `Person ${i}`,
  ...(source === SMS_FORMS.checkout
    ? {
        checkoutRef: `pck_${String(i).padStart(32, '0')}`,
        cart: checkout.cart ?? 'cohort-full',
        orderId,
        stripeSessionId: checkout.session === undefined ? (orderId ? `cs_${i}` : null) : checkout.session,
      }
    : {}),
});

const read = async (): Promise<SmsTickReport> => {
  const res = await app.inject({ method: 'GET', url: URL, headers: { cookie: await app.signInAs('st_owner') } });
  expect(res.statusCode).toBe(200);
  expect(res.headers['cache-control']).toBe('private, no-store');
  return res.json() as SmsTickReport;
};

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
  const db = await testDatabase();
  await db.insert(users).values([
    { id: 'u-pat', email: 'pat@example.com', name: 'Pat', kind: 'learner', tier: 'team', role: 'Team Owner', status: 'active', joined: NOW, seq: 900 },
    { id: 'u-kim', email: 'kim@example.com', name: 'Kim', kind: 'learner', tier: 'team', role: 'Agent', status: 'active', joined: NOW, seq: 901 },
    { id: 'u-lee', email: 'lee@example.com', name: 'Lee', kind: 'learner', tier: 'team', role: 'Agent', status: 'active', joined: NOW, seq: 902 },
    { id: 'u-test', email: 'test@example.com', name: 'Test', kind: 'learner', tier: 'team', role: 'Agent', status: 'active', joined: NOW, seq: 903, isTest: true },
  ]);
});

describe('GET /api/console/sms/opt-ins (D-288, D-289)', () => {
  it('with nothing on record, lists every form with zeros and no rate', async () => {
    const report = await read();
    expect(report.asOf).toBe(NOW);
    expect(report.sources.map((s) => [s.source, s.basis, s.rows, s.program, s.marketing, s.programPercent, s.marketingPercent])).toEqual([
      ['pre-checkout', 'submissions', 0, 0, 0, null, null],
      ['ai101-waitlist', 'submissions', 0, 0, 0, null, null],
      ['learn-account-profile', 'learners', 0, 0, 0, null, null],
    ]);
  });

  it('counts each box by form and wording version, with rates, orders and no personal detail', async () => {
    const db = await testDatabase();
    await db.insert(smsFormConsents).values([
      // The pre-checkout page: four submissions, one with no number or box, two paid.
      form(SMS_FORMS.checkout, '+18015550101', true, true, 1, 'ord_1'),
      form(SMS_FORMS.checkout, '+18015550102', true, false, 2, 'ord_2'),
      form(SMS_FORMS.checkout, '+18015550103', false, true, 3),
      form(SMS_FORMS.checkout, null, false, false, 4),
      // D-289: a $37 skill bought through the page (a checkout, not an order), and an Insiders submission not paid.
      form(SMS_FORMS.checkout, '+18015550108', true, false, 8, null, { cart: 'skill', session: 'cs_skill' }),
      form(SMS_FORMS.checkout, null, false, false, 9, null, { cart: 'insiders-monthly' }),
      // The /ai101 waitlist: two submissions on v2, one on the one-box words (box 1 by D-288's rule).
      form(SMS_FORMS.ai101Waitlist, '+18015550105', true, false, 5),
      form(SMS_FORMS.ai101Waitlist, null, false, false, 6),
      { ...form(SMS_FORMS.ai101Waitlist, '+18015550107', true, false, 7), consentTextVersion: SMS_OPTIN_V1 },
    ]);
    // /learn/account: Pat both boxes, Kim box 1 then opted out, Lee on the one-box words, and a test account left out.
    const save = async (userId: string, consent: boolean, marketing: boolean) => {
      const res = await app.inject({
        method: 'PUT',
        url: '/api/me/sms',
        headers: { cookie: await app.signInAs(userId), 'content-type': 'application/json' },
        payload: { phone: '(801) 555-0134', consent, marketing, version: SMS_OPTIN.version, sourceUrl: PAGE },
      });
      expect(res.statusCode).toBe(200);
    };
    await save('u-pat', true, true);
    await save('u-kim', true, false);
    await save('u-kim', false, false);
    await save('u-test', true, true);
    await db.insert(smsConsents).values({
      userId: 'u-lee', phone: '+18015550199', smsConsent: true, consentAt: NOW, consentText: 'The one box.', consentTextVersion: SMS_OPTIN_V1,
      termsVersion: TERMS_VERSION, sourceForm: SMS_FORMS.learnAccount, sourceUrl: PAGE, updatedAt: NOW, revision: 1,
    });

    const report = await read();
    const [checkout, waitlist, account] = report.sources;
    expect(checkout).toMatchObject({ source: 'pre-checkout', rows: 6, withPhone: 4, program: 3, marketing: 2, both: 1, orders: 2, checkouts: 3, programPercent: 50, marketingPercent: 33.3 });
    // By cart, in the order the page sells them.
    expect(checkout?.carts.map((c) => [c.cart, c.rows, c.program, c.marketing, c.orders, c.checkouts])).toEqual([
      ['cohort-full', 4, 2, 2, 2, 2],
      ['insiders-monthly', 1, 0, 0, 0, 0],
      ['skill', 1, 1, 0, 0, 1],
    ]);
    expect(waitlist?.carts).toEqual([]);
    expect(waitlist).toMatchObject({ source: 'ai101-waitlist', rows: 3, withPhone: 2, program: 2, marketing: 0, both: 0, programPercent: 66.7, marketingPercent: 0 });
    expect(waitlist?.versions.map((v) => [v.version, v.rows, v.program])).toEqual([
      ['sms-optin-v2', 2, 1],
      ['sms-optin-v1', 1, 1],
    ]);
    expect(account).toMatchObject({ source: 'learn-account-profile', basis: 'learners', rows: 3, withPhone: 3, program: 2, marketing: 1, both: 1, orders: 0, programPercent: 66.7, marketingPercent: 33.3 });
    expect(account?.versions.map((v) => [v.version, v.rows, v.program, v.marketing])).toEqual([
      ['sms-optin-v2', 2, 1, 1],
      ['sms-optin-v1', 1, 1, 0],
    ]);
    expect(report.formTotals).toMatchObject({ rows: 9, withPhone: 6, program: 5, marketing: 2, both: 1, orders: 2, checkouts: 3, programPercent: 55.6, marketingPercent: 22.2 });
    // Counts only: no name, email or number in the answer.
    const body = JSON.stringify(report);
    for (const secret of ['example.com', 'Person', '+1801', 'pck_', 'cs_']) expect(body).not.toContain(secret);
  });
});
