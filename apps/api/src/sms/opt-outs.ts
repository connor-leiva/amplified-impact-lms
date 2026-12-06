// A number's STOP and START (D-290): what the inbound webhook records, and what every send checks first.
//
// STOP (any of `SMS_STOP_KEYWORDS`, or Twilio's own OptOutType STOP) opts the number out of every text, of both
// kinds: `sms_opt_outs.opted_out` goes true, any confirmation still waiting to go out is suppressed, and the row is
// marked due for GoHighLevel (`sms-optout` and SMS DND, jobs/ghl-sms.ts).
//
// START (`START`, `YES`, `UNSTOP`, or OptOutType START) opts it back in, but only for a number with a consent on
// record: a ticked box on /learn/account (`sms_consents`) or on a public form (`sms_form_consents`), for either kind.
// Then `opted_out` goes false and GoHighLevel takes `sms-optout` and DND off; texts resume for exactly the kinds that
// number consented to, because a send still needs that kind's consent. A START from a number with no consent on
// record changes nothing and is recorded as `no_consent`.
//
// THE CONSENTS ARE NOT TOUCHED. A STOP never rewrites a consent row, and a START never creates one: the boxes say
// what someone agreed to, and the opt-out sits on top of them. Nor does a form clear an opt-out: a box ticked after
// a STOP is recorded as a consent, and nothing is sent to that number until it replies START.
//
// A form's consent counts for a kind unless a learner with the same address has since opted out of that box on
// /learn/account (the rule jobs/ghl-sms.ts already uses). An unticked box is never an opt-out of anything.
//
// ONE NUMBER AT A TIME. Each reply is recorded under a transaction-scoped advisory lock on its number
// (`pg_advisory_xact_lock(290, hashtext(phone))`, the two-int form, whose keys never meet the scheduler's one-bigint
// locks or the Resend webhook's 263), the same lock the confirmation queue takes.

import { and, eq, sql } from 'drizzle-orm';
import type { SmsConfirmBoxes, SmsKeyword } from '@ai/core/sms-messaging';
import type { Database } from '../db/client';
import { smsConsents, smsFormConsents, smsKeywordEvents, smsMessages, smsOptOuts, users } from '../db/schema';

export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Db = Database | Tx;

/** Holds the number's lock until the transaction ends. 290 is this decision's number. */
export const lockPhone = (tx: Tx, phone: string) => tx.execute(sql`select pg_advisory_xact_lock(290, hashtext(${phone}::text))`);

/** The kinds this number has a consent on record for, from either table. */
export async function consentedKinds(db: Db, phone: string): Promise<SmsConfirmBoxes> {
  const formBox = (box: 'program_consent' | 'marketing_consent', learner: 'sms_consent' | 'marketing_consent', optedOut: 'opted_out_at' | 'marketing_opted_out_at') => sql`
    exists (select 1 from ${smsFormConsents} f
             where f.phone = ${phone} and f.${sql.raw(box)}
               and not exists (select 1 from ${smsConsents} c join ${users} u on u.id = c.user_id
                                where lower(u.email) = lower(f.email) and not c.${sql.raw(learner)} and c.${sql.raw(optedOut)} > f.consent_at))`;
  const [row] = (await db.execute(sql`
    select (exists (select 1 from ${smsConsents} where phone = ${phone} and sms_consent) or ${formBox('program_consent', 'sms_consent', 'opted_out_at')}) as program,
           (exists (select 1 from ${smsConsents} where phone = ${phone} and marketing_consent) or ${formBox('marketing_consent', 'marketing_consent', 'marketing_opted_out_at')}) as marketing`)) as unknown as {
    program: boolean;
    marketing: boolean;
  }[];
  return { program: row?.program === true, marketing: row?.marketing === true };
}

/** Whether this number has replied STOP and not START since. */
export async function isOptedOut(db: Db, phone: string): Promise<boolean> {
  const [row] = await db.select({ optedOut: smsOptOuts.optedOut }).from(smsOptOuts).where(eq(smsOptOuts.phone, phone)).limit(1);
  return row?.optedOut === true;
}

export type KeywordOutcome = 'opted_out' | 'opted_in' | 'no_consent';

export type KeywordResult =
  | { kind: 'duplicate' }
  | { kind: 'recorded'; outcome: KeywordOutcome; consented: SmsConfirmBoxes | null; suppressed: number };

/** Due for GoHighLevel at once, as a consent save marks its row: a new revision, attempts from zero, no lease. */
const ghlDue = { revision: sql`${smsOptOuts.revision} + 1`, ghlSyncedAt: null, ghlAttempts: 0, ghlNextAttemptAt: null, ghlError: null };

/** One STOP or START reply, once per Twilio MessageSid. */
export async function recordKeyword(db: Database, input: { messageSid: string; phone: string; keyword: SmsKeyword }, now: number): Promise<KeywordResult> {
  const { messageSid, phone, keyword } = input;
  return db.transaction(async (tx) => {
    await lockPhone(tx, phone);
    const [seen] = await tx.select({ id: smsKeywordEvents.id }).from(smsKeywordEvents).where(eq(smsKeywordEvents.messageSid, messageSid)).limit(1);
    if (seen) return { kind: 'duplicate' };

    let outcome: KeywordOutcome;
    let consented: SmsConfirmBoxes | null = null;
    let suppressed = 0;
    if (keyword.kind === 'stop') {
      const values = { optedOut: true, optedOutAt: now, optOutKeyword: keyword.keyword, updatedAt: now };
      await tx
        .insert(smsOptOuts)
        .values({ phone, ...values, revision: 1 })
        .onConflictDoUpdate({ target: smsOptOuts.phone, set: { ...values, ...ghlDue } });
      // Nothing still waiting goes out. A message already handed to Twilio is Twilio's to block.
      const held = await tx
        .update(smsMessages)
        .set({ state: 'suppressed', nextAttemptAt: null, errorCode: 'opted-out' })
        .where(and(eq(smsMessages.phone, phone), eq(smsMessages.state, 'pending')))
        .returning({ id: smsMessages.id });
      suppressed = held.length;
      outcome = 'opted_out';
    } else {
      consented = await consentedKinds(tx, phone);
      if (!consented.program && !consented.marketing) {
        outcome = 'no_consent';
      } else {
        const values = { optedOut: false, optedInAt: now, optInKeyword: keyword.keyword, updatedAt: now };
        await tx
          .insert(smsOptOuts)
          .values({ phone, ...values, revision: 1 })
          .onConflictDoUpdate({ target: smsOptOuts.phone, set: { ...values, ...ghlDue } });
        outcome = 'opted_in';
      }
    }
    await tx.insert(smsKeywordEvents).values({ messageSid, phone, kind: keyword.kind, keyword: keyword.keyword, outcome, at: now });
    return { kind: 'recorded', outcome, consented, suppressed };
  });
}
