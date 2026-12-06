// The SMS tick-rate report (D-288): how often each SMS box is ticked, by the form it was on. Registered by
// `registerConsoleRoutes` inside its scope, so its `private, no-store` hook covers every answer here.
//
//   GET /api/console/sms/opt-ins   → `SmsTickReport` (`@ai/core/sms-report`): for each form, its rows, how many gave
//                                    a number, box 1's and box 2's counts and tick rates, both, orders, completed
//                                    checkouts, the same by wording version, and (the pre-checkout page's) by cart.
//                                    `ops.read` (Owner, Admin).
//
// WHAT IT COUNTS. `sms_form_consents` (one row per submission of the /ai101 waitlist or of the pre-checkout page in
// front of every Payment Link, D-289), and `sms_consents` (one row per learner who has saved /learn/account's SMS section, counted
// as they stand now; test accounts left out). Counts only: no name, email or number leaves the server.
//
// READ-ONLY. Nothing here writes, `audit_log` included (a refusal's row is the guard's, as on every Console route).

import type { FastifyInstance, FastifyReply } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { SMS_FORMS } from '@ai/core/sms-consent';
import { smsTickReport } from '@ai/core/sms-report';
import type { SmsTickCounts } from '@ai/core/sms-report';
import { requireSession } from '../auth';
import { getDb } from '../db/client';
import { smsConsents, smsFormConsents, users } from '../db/schema';
import { clock } from '../lib/clock';
import { requireConsole } from './guard';
import { CONSOLE_RATE, limit } from './routes';

export const SMS_REPORT_PATHS = {
  smsOptIns: '/api/console/sms/opt-ins',
} as const;

const count = sql<number>`count(*)::int`;

/** Each public form's submissions, by wording version and (the pre-checkout page's) cart. */
async function formCounts(): Promise<SmsTickCounts[]> {
  const db = await getDb();
  const t = smsFormConsents;
  return db
    .select({
      source: t.sourceForm,
      version: t.consentTextVersion,
      cart: t.cart,
      rows: count,
      withPhone: sql<number>`count(${t.phone})::int`,
      program: sql<number>`count(*) filter (where ${t.programConsent})::int`,
      marketing: sql<number>`count(*) filter (where ${t.marketingConsent})::int`,
      both: sql<number>`count(*) filter (where ${t.programConsent} and ${t.marketingConsent})::int`,
      orders: sql<number>`count(${t.orderId})::int`,
      checkouts: sql<number>`count(${t.stripeSessionId})::int`,
    })
    .from(t)
    .groupBy(t.sourceForm, t.consentTextVersion, t.cart);
}

/** /learn/account's learners as they stand now, by the newest wording each agreed to. */
async function accountCounts(): Promise<SmsTickCounts[]> {
  const db = await getDb();
  const t = smsConsents;
  const version = sql<string | null>`coalesce(${t.marketingConsentTextVersion}, ${t.consentTextVersion})`;
  const rows = await db
    .select({
      version,
      rows: count,
      withPhone: sql<number>`count(${t.phone})::int`,
      program: sql<number>`count(*) filter (where ${t.smsConsent})::int`,
      marketing: sql<number>`count(*) filter (where ${t.marketingConsent})::int`,
      both: sql<number>`count(*) filter (where ${t.smsConsent} and ${t.marketingConsent})::int`,
    })
    .from(t)
    .innerJoin(users, eq(users.id, t.userId))
    .where(eq(users.isTest, false))
    .groupBy(version);
  return rows.map((r) => ({ ...r, source: SMS_FORMS.learnAccount, orders: 0, checkouts: 0 }));
}

export function registerSmsReportRoutes(scope: FastifyInstance): void {
  scope.get(
    SMS_REPORT_PATHS.smsOptIns,
    { preHandler: [requireSession, requireConsole('ops.read')], config: limit(CONSOLE_RATE.read) },
    async (_req, reply): Promise<FastifyReply> => {
      const [forms, account] = await Promise.all([formCounts(), accountCounts()]);
      return reply.send(smsTickReport([...forms, ...account], clock.now()));
    },
  );
}
