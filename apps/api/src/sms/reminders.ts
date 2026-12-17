// Session reminder texts. Staff schedule one (routes/sms-reminders.ts). When `send_at` has arrived, this writes
// one `sms_messages` row per learner who opted in to session texts, and the SMS sender delivers those rows through
// `sendClaimed`. A STOP, a missing consent, SMS_ENABLED and the Twilio configuration are all decided there, at send
// time, not here.
//
// AT MOST ONCE. The schedule row moves from `scheduled` to `queued` in the same transaction as the inserts, and only
// the update that still sees `scheduled` does the insert. Two passes, or two replicas, cannot both queue it. Partial
// unique indexes on (reminder, learner) and (reminder, phone) hold the same rule in the database, including when a
// pass is cut off and retried. A row that was disabled, suppressed or failed is still that learner's one row, so it
// is not written again.

import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import { SMS_REMINDER_KIND, reminderBodyForRecipient } from '@ai/core';
import { signJoinToken } from '../join/token';
import { audit } from '../console/audit';
import type { Database } from '../db/client';
import { sessions, smsConsents, smsFormConsents, smsMessages, smsSessionReminders, users } from '../db/schema';
import { cohortRoster } from '../lib/cohort-roster';
import type { SmsLog } from './messages';

/** A reminder this far past its send time is not sent. The session it describes may already have started. */
export const SMS_REMINDER_LATE_MS = 10 * 60_000;

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Db = Database | Tx;

export interface ReminderRecipient {
  userId: string;
  phone: string;
}

/**
 * Learners in the cohort who opted in to session texts (the program box on their account, or on a form for their
 * address when the account has not since opted out of that box), each with the number that consent is on. A learner
 * whose number is already in the list is left out, so one number is not texted twice for one reminder. Test accounts
 * are not in the roster, so they are not here. STOP is not applied here: the send door reads it when the text goes out.
 */
export async function programReminderRecipients(db: Db, cohortId: string): Promise<{ recipients: ReminderRecipient[]; sharedPhones: number }> {
  const roster = await cohortRoster(db);
  const ids = roster[cohortId]?.learners ?? [];
  if (ids.length === 0) return { recipients: [], sharedPhones: 0 };
  const people = await db.select({ id: users.id, email: users.email }).from(users).where(inArray(users.id, ids));
  const consents = await db
    .select({
      userId: smsConsents.userId,
      phone: smsConsents.phone,
      smsConsent: smsConsents.smsConsent,
      optedOutAt: smsConsents.optedOutAt,
    })
    .from(smsConsents)
    .where(inArray(smsConsents.userId, ids));
  const byUser = new Map(consents.map((c) => [c.userId, c]));
  const emails = [...new Set(people.map((p) => p.email.toLowerCase()))];
  const forms = emails.length
    ? await db
        .select({ email: smsFormConsents.email, phone: smsFormConsents.phone, consentAt: smsFormConsents.consentAt })
        .from(smsFormConsents)
        .where(and(eq(smsFormConsents.programConsent, true), inArray(sql`lower(${smsFormConsents.email})`, emails)))
    : [];
  const formsByEmail = new Map<string, { phone: string; consentAt: number }[]>();
  for (const form of forms) {
    if (!form.phone) continue;
    const key = form.email.toLowerCase();
    const list = formsByEmail.get(key) ?? [];
    list.push({ phone: form.phone, consentAt: form.consentAt });
    formsByEmail.set(key, list);
  }

  const recipients: ReminderRecipient[] = [];
  const seen = new Set<string>();
  let sharedPhones = 0;
  for (const person of [...people].sort((a, b) => a.id.localeCompare(b.id))) {
    const consent = byUser.get(person.id);
    let phone: string | null = null;
    if (consent?.smsConsent && consent.phone) {
      phone = consent.phone;
    } else {
      const qualifying = (formsByEmail.get(person.email.toLowerCase()) ?? [])
        .filter((form) => !(consent && !consent.smsConsent && consent.optedOutAt !== null && consent.optedOutAt > form.consentAt))
        .sort((a, b) => b.consentAt - a.consentAt);
      phone = qualifying[0]?.phone ?? null;
    }
    if (!phone) continue;
    if (seen.has(phone)) {
      sharedPhones += 1;
      continue;
    }
    seen.add(phone);
    recipients.push({ userId: person.id, phone });
  }
  return { recipients, sharedPhones };
}

export interface EnqueueResult {
  reminders: number;
  messages: number;
  missed: number;
}

/** Queue every scheduled text whose time has come. One that is more than 10 minutes late is marked missed and not sent. */
export async function enqueueDueReminders(db: Database, now: number, log: SmsLog): Promise<EnqueueResult> {
  const due = await db
    .select({ id: smsSessionReminders.id })
    .from(smsSessionReminders)
    .where(and(eq(smsSessionReminders.status, 'scheduled'), lte(smsSessionReminders.sendAt, now)))
    .orderBy(smsSessionReminders.sendAt, smsSessionReminders.id);
  const result: EnqueueResult = { reminders: 0, messages: 0, missed: 0 };
  for (const dueRow of due) {
    const outcome = await db.transaction(async (tx) => {
      const [claimed] = await tx
        .select()
        .from(smsSessionReminders)
        .where(and(eq(smsSessionReminders.id, dueRow.id), eq(smsSessionReminders.status, 'scheduled'), lte(smsSessionReminders.sendAt, now)))
        .limit(1)
        .for('update');
      if (!claimed) return null;
      if (now > claimed.sendAt + SMS_REMINDER_LATE_MS) {
        await tx.update(smsSessionReminders).set({ status: 'missed' }).where(and(eq(smsSessionReminders.id, claimed.id), eq(smsSessionReminders.status, 'scheduled')));
        const [session] = await tx.select({ title: sessions.title }).from(sessions).where(eq(sessions.id, claimed.sessionId)).limit(1);
        await audit(
          null,
          {
            action: 'sms.reminder_missed',
            outcome: 'ok',
            actor: { source: 'system', role: 'sms-sender' },
            target: { type: 'sms_session_reminder', id: claimed.id, label: session?.title ?? 'Session' },
            after: { sendAt: claimed.sendAt, lateMs: now - claimed.sendAt, body: claimed.body },
          },
          tx,
        );
        log.info({ reminder: claimed.id, sendAt: claimed.sendAt, lateMs: now - claimed.sendAt, body: claimed.body }, 'Session reminder missed: more than 10 minutes past its time, so it was not sent');
        return { kind: 'missed' as const };
      }
      await tx.update(smsSessionReminders).set({ status: 'queued' }).where(and(eq(smsSessionReminders.id, claimed.id), eq(smsSessionReminders.status, 'scheduled')));
      const { recipients, sharedPhones } = await programReminderRecipients(tx, claimed.cohortId);
      if (recipients.length > 0) {
        await tx
          .insert(smsMessages)
          .values(
            recipients.map((r) => {
              const token = signJoinToken(claimed.sessionId, r.userId);
              return {
                phone: r.phone,
                kind: SMS_REMINDER_KIND,
                program: true,
                marketing: false,
                body: token ? reminderBodyForRecipient(claimed.body, claimed.sessionId, token) : claimed.body,
                state: 'pending',
                sourceForm: 'session-reminder',
                reminderId: claimed.id,
                userId: r.userId,
                createdAt: now,
              };
            }),
          )
          .onConflictDoNothing();
      }
      if (sharedPhones > 0) log.info({ reminder: claimed.id, sharedPhones }, 'Session reminder skipped a learner whose number was already on this text');
      return { kind: 'queued' as const, messages: recipients.length };
    });
    if (outcome === null) continue;
    if (outcome.kind === 'missed') {
      result.missed += 1;
      continue;
    }
    result.reminders += 1;
    result.messages += outcome.messages;
    log.info({ reminder: dueRow.id, messages: outcome.messages }, 'Session reminder queued');
  }
  return result;
}
