// Texts the app sends through Twilio (D-290). Today one kind: the opt-in confirmation, once per number per box.
//
//   requestConfirmation  after a consent is saved (the /ai101 waitlist, the pre-checkout page, /learn/account): in
//                        the background, queue one confirmation naming the boxes this save newly ticked that the
//                        number has never been confirmed for, then try to send it. Never awaited by the save, and
//                        nothing it does can fail, delay or undo one.
//   runSmsSender         the loop's pass (jobs/sms-sender.ts): sends what is still due (a retry after a 429 or a 5xx).
//   recordTwilioStatus   Twilio's delivery status callback, onto the message it names.
//
// THE ONE DOOR. Every send goes through `sendClaimed`, which checks, in order: the number has not replied STOP
// (`sms_opt_outs`, else `suppressed`); the number has a consent on record for every kind the text is (else
// `suppressed`, `no-consent`), so after a START texts resume only for the kinds it consented to; `SMS_ENABLED` is
// true (else `disabled`, with what would have been sent in the log); Twilio is configured (else `disabled`, logged as
// an error). Only then is Twilio called. A session reminder is queued by `enqueueDueReminders` and sent here, so a
// STOP, a missing consent and the gate stop it the same way. An offer, if one is added later, must come through here too.
//
// ONCE PER NUMBER PER BOX. The queue takes the number's advisory lock (`lockPhone`), subtracts the boxes already
// confirmed or on their way, and writes one message for what is left, with the text for exactly those boxes. Two
// partial unique indexes on `sms_messages` hold the same rule in the database. A message that never went out
// (`disabled`, `suppressed`, `failed`) confirms nothing, so the same box ticked later can still be confirmed.
//
// AT MOST ONCE. A send that timed out, or a claim cut off mid-send by a redeploy, may have reached Twilio, so it is
// marked `failed` and never tried again: a missing confirmation is better than two. Only a 429, a 5xx, a network
// error or refused credentials (none of which sent anything) are retried, a few times, minutes apart.
//
// PRIVACY. Logs carry the message id, the form, the boxes, Twilio's SID and status, and the number masked to its last
// four digits (`maskSmsPhone`); never the whole number or the Auth Token. A database error is logged by its code
// alone: drizzle's message carries every bound value, the number among them.

import { and, asc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { confirmBoxList, maskSmsPhone, nextTwilioStatus, smsConfirmationText } from '@ai/core/sms-messaging';
import type { SmsForm, SmsFormRecord } from '@ai/core/sms-consent';
import { getDb } from '../db/client';
import type { Database } from '../db/client';
import { smsConsents, smsMessages } from '../db/schema';
import { clock } from '../lib/clock';
import { readTwilioConfig, sendTwilioMessage, smsEnabled } from '../integrations/twilio';
import type { Fetch, TwilioConfig } from '../integrations/twilio';
import { consentedKinds, isOptedOut, lockPhone } from './opt-outs';

export const SMS_BATCH = 25;
/** How long a claimed message is held before the loop calls it interrupted. A send takes seconds. */
export const SMS_LEASE_MS = 2 * 60_000;
/** The wait before each retry, in order; after the last, the message has failed. */
export const SMS_BACKOFF_MS = [1, 5, 15].map((m) => m * 60_000);
export const SMS_MAX_ATTEMPTS = SMS_BACKOFF_MS.length + 1;

export interface SmsLog {
  info(o: object, m: string): void;
  warn(o: object, m: string): void;
  error(o: object, m: string): void;
}

export interface SmsDeps {
  /** `SMS_ENABLED`, read when the message is sent. */
  enabled: boolean;
  config: TwilioConfig | null;
  /** Twilio's fetch; the global one when absent. */
  fetch?: Fetch;
  log: SmsLog;
  now: () => number;
}

/** The environment as it is now: the gate and the three Twilio variables, read on every send. */
export const envSmsDeps = (log: SmsLog): SmsDeps => ({ enabled: smsEnabled(), config: readTwilioConfig(), log, now: () => clock.now() });

type MessageRow = typeof smsMessages.$inferSelect;

/** A thrown error as something safe to log: its code, or its name. Never its message. */
export function errorReason(err: unknown): string {
  const cause = (err as { cause?: { code?: unknown } } | null)?.cause;
  const code = (err as { code?: unknown } | null)?.code ?? cause?.code;
  if (typeof code === 'string' && code !== '') return code;
  return err instanceof Error ? err.name : 'error';
}

// --- the queue -------------------------------------------------------------------------------------

/** One consent just saved, as a confirmation request. */
export interface ConfirmationRequest {
  /** E.164, or null (then nothing is sent). */
  phone: string | null;
  /** The boxes this save newly ticked: each a consent just recorded. An unticked box is never one of them. */
  program: boolean;
  marketing: boolean;
  sourceForm: SmsForm;
  /** The page the form was on (origin and path), as its consent row records it. */
  sourceUrl: string | null;
  consentTable: 'sms_consents' | 'sms_form_consents';
  /** The learner's id, or the form row's id. */
  consentId: string;
}

/** A public form's row (`sms_form_consents`) as its confirmation request: its ticked boxes, form and page. */
export function formConfirmation(id: number, record: SmsFormRecord): ConfirmationRequest {
  return {
    phone: record.phone,
    program: record.programConsent,
    marketing: record.marketingConsent,
    sourceForm: record.sourceForm,
    sourceUrl: record.sourceUrl,
    consentTable: 'sms_form_consents',
    consentId: String(id),
  };
}

export type QueueResult = { kind: 'nothing' } | { kind: 'already' } | { kind: 'queued'; id: number; program: boolean; marketing: boolean };

/**
 * Queue one confirmation for the boxes in `request` that this number has no confirmation for yet (sent or on its
 * way). `already` when every one of them has one; `nothing` with no number or no box.
 */
export async function queueConfirmation(db: Database, request: ConfirmationRequest, now: number): Promise<QueueResult> {
  const { phone } = request;
  if (phone === null || !(request.program || request.marketing)) return { kind: 'nothing' };
  return db.transaction(async (tx) => {
    await lockPhone(tx, phone);
    const held = await tx
      .select({ program: smsMessages.program, marketing: smsMessages.marketing })
      .from(smsMessages)
      .where(and(eq(smsMessages.phone, phone), eq(smsMessages.kind, 'optin_confirmation'), inArray(smsMessages.state, ['pending', 'sending', 'sent'])));
    const program = request.program && !held.some((h) => h.program);
    const marketing = request.marketing && !held.some((h) => h.marketing);
    const body = smsConfirmationText({ program, marketing });
    if (body === null) return { kind: 'already' };
    const [row] = await tx
      .insert(smsMessages)
      .values({
        phone,
        kind: 'optin_confirmation',
        program,
        marketing,
        body,
        state: 'pending',
        sourceForm: request.sourceForm,
        sourceUrl: request.sourceUrl,
        consentTable: request.consentTable,
        consentId: request.consentId,
        createdAt: now,
      })
      .returning({ id: smsMessages.id });
    return { kind: 'queued', id: row!.id, program, marketing };
  });
}

// --- the send --------------------------------------------------------------------------------------

export type SendOutcome = 'sent' | 'disabled' | 'suppressed' | 'failed' | 'retry' | 'skipped';

const RETRYABLE = new Set(['rate-limited', 'server', 'network', 'unauthorized']);

/** Claim one message by id, if it is due, and send it through the one door. */
export async function deliverMessage(db: Database, id: number, deps: SmsDeps): Promise<SendOutcome> {
  const now = deps.now();
  const [row] = await db
    .update(smsMessages)
    .set({ state: 'sending', attempts: sql`${smsMessages.attempts} + 1`, nextAttemptAt: now + SMS_LEASE_MS })
    .where(and(eq(smsMessages.id, id), eq(smsMessages.state, 'pending'), or(isNull(smsMessages.nextAttemptAt), lte(smsMessages.nextAttemptAt, now))))
    .returning();
  if (!row) return 'skipped';
  return sendClaimed(db, row, deps);
}

/** The one door: STOP, then the gate, then the configuration, then Twilio. Records the outcome on the row. */
async function sendClaimed(db: Database, row: MessageRow, deps: SmsDeps): Promise<SendOutcome> {
  const { log } = deps;
  const where = { message: row.id, to: maskSmsPhone(row.phone), form: row.sourceForm, boxes: confirmBoxList(row) };
  const finish = (set: Partial<typeof smsMessages.$inferInsert>) =>
    db.update(smsMessages).set(set).where(and(eq(smsMessages.id, row.id), eq(smsMessages.state, 'sending')));

  if (await isOptedOut(db, row.phone)) {
    await finish({ state: 'suppressed', nextAttemptAt: null, errorCode: 'opted-out' });
    log.info(where, 'SMS not sent: the number replied STOP and has not replied START');
    return 'suppressed';
  }
  const consented = await consentedKinds(db, row.phone);
  if ((row.program && !consented.program) || (row.marketing && !consented.marketing)) {
    await finish({ state: 'suppressed', nextAttemptAt: null, errorCode: 'no-consent' });
    log.info({ ...where, consented: confirmBoxList(consented) }, 'SMS not sent: the number has no consent on record for every kind of text it is');
    return 'suppressed';
  }
  if (!deps.enabled) {
    await finish({ state: 'disabled', nextAttemptAt: null, errorCode: 'sms-disabled' });
    log.info({ ...where, body: row.body }, 'SMS_ENABLED is not true: logged what would have been sent and made no Twilio call');
    return 'disabled';
  }
  if (!deps.config) {
    await finish({ state: 'disabled', nextAttemptAt: null, errorCode: 'not-configured' });
    log.error(
      { ...where, body: row.body },
      'SMS_ENABLED is true but TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_MESSAGING_SERVICE_SID are not all set: logged what would have been sent and made no Twilio call',
    );
    return 'disabled';
  }

  const result = await sendTwilioMessage({ to: row.phone, body: row.body }, { config: deps.config, ...(deps.fetch ? { fetch: deps.fetch } : {}) });
  const at = deps.now();
  if (result.ok) {
    await finish({ state: 'sent', twilioSid: result.sid, twilioStatus: result.status, errorCode: null, nextAttemptAt: null, sentAt: at, statusAt: at });
    // D-285's column, waiting for this: when a learner's confirmation went out.
    if (row.consentTable === 'sms_consents' && row.consentId) {
      await db.update(smsConsents).set({ confirmationSentAt: at }).where(eq(smsConsents.userId, row.consentId));
    }
    log.info({ ...where, sid: result.sid, status: result.status }, 'SMS sent');
    return 'sent';
  }
  const code = result.code ?? `${result.kind}${result.status === undefined ? '' : `:${result.status}`}`;
  if (RETRYABLE.has(result.kind) && row.attempts < SMS_MAX_ATTEMPTS) {
    await finish({ state: 'pending', nextAttemptAt: at + SMS_BACKOFF_MS[row.attempts - 1]!, errorCode: code });
    log.warn({ ...where, kind: result.kind, status: result.status, code: result.code, attempts: row.attempts }, 'SMS not sent yet: Twilio is unavailable; it is retried');
    return 'retry';
  }
  await finish({ state: 'failed', nextAttemptAt: null, errorCode: code });
  log[result.kind === 'rejected' ? 'warn' : 'error']({ ...where, kind: result.kind, status: result.status, code: result.code, attempts: row.attempts }, 'SMS not sent: Twilio refused it, or it may have been sent and is never retried');
  return 'failed';
}

// --- in the background, after a save ---------------------------------------------------------------

const inFlight = new Set<Promise<void>>();

export interface RequestOptions {
  db?: () => Database;
  deps?: Partial<SmsDeps>;
}

/**
 * After a consent is saved: queue its confirmation and try to send it, in the background. Returns at once. A failure
 * is logged by its code and goes no further; a queued message the first try could not send is the loop's.
 */
export function requestConfirmation(request: ConfirmationRequest, log: SmsLog, options: RequestOptions = {}): void {
  if (request.phone === null || !(request.program || request.marketing)) return;
  const done: Promise<void> = (async () => {
    const db = (options.db ?? getDb)();
    const deps: SmsDeps = { ...envSmsDeps(log), ...options.deps };
    const queued = await queueConfirmation(db, request, deps.now());
    if (queued.kind === 'already') {
      log.info({ to: maskSmsPhone(request.phone), form: request.sourceForm }, 'SMS confirmation not queued: this number was already confirmed for every box ticked');
      return;
    }
    if (queued.kind !== 'queued') return;
    await deliverMessage(db, queued.id, deps);
  })()
    .catch((err: unknown) => log.error({ reason: errorReason(err), form: request.sourceForm }, 'SMS confirmation failed before it reached Twilio; anything queued is retried by the loop'))
    .finally(() => inFlight.delete(done));
  inFlight.add(done);
}

/** Resolves once every background confirmation started so far has finished. Tests call it before they read. */
export async function settleSms(): Promise<void> {
  while (inFlight.size) await Promise.all([...inFlight]);
}

// --- the loop's pass -------------------------------------------------------------------------------

export interface SmsSenderRun {
  interrupted: number;
  claimed: number;
  sent: number;
  disabled: number;
  suppressed: number;
  failed: number;
  retry: number;
}

/** One pass: give up on interrupted claims, then send every message that is due, oldest first. */
export async function runSmsSender(db: Database, deps: SmsDeps, batch: number = SMS_BATCH): Promise<SmsSenderRun> {
  const now = deps.now();
  const run: SmsSenderRun = { interrupted: 0, claimed: 0, sent: 0, disabled: 0, suppressed: 0, failed: 0, retry: 0 };
  // A claim whose lease ran out was cut off mid-send: it may have reached Twilio, so it is never sent again.
  const stale = await db
    .update(smsMessages)
    .set({ state: 'failed', nextAttemptAt: null, errorCode: 'interrupted' })
    .where(and(eq(smsMessages.state, 'sending'), lte(smsMessages.nextAttemptAt, now)))
    .returning({ id: smsMessages.id });
  run.interrupted = stale.length;
  if (stale.length) deps.log.error({ messages: stale.map((r) => r.id) }, 'SMS sends were cut off mid-send; marked failed and never retried (they may have gone out)');

  const due = db
    .select({ id: smsMessages.id })
    .from(smsMessages)
    .where(and(eq(smsMessages.state, 'pending'), or(isNull(smsMessages.nextAttemptAt), lte(smsMessages.nextAttemptAt, now))))
    .orderBy(asc(smsMessages.createdAt), asc(smsMessages.id))
    .limit(batch)
    .for('update', { skipLocked: true });
  const rows = await db
    .update(smsMessages)
    .set({ state: 'sending', attempts: sql`${smsMessages.attempts} + 1`, nextAttemptAt: now + SMS_LEASE_MS })
    .where(inArray(smsMessages.id, due))
    .returning();
  run.claimed = rows.length;
  for (const row of rows.sort((a, b) => a.createdAt - b.createdAt || a.id - b.id)) {
    const outcome = await sendClaimed(db, row, deps);
    if (outcome !== 'skipped') run[outcome] += 1;
  }
  return run;
}

// --- Twilio's status callback ----------------------------------------------------------------------

export type StatusResult = 'updated' | 'unchanged' | 'unknown';

/**
 * A delivery status for the message Twilio names: kept only if it moves the message forward (`nextTwilioStatus`),
 * with Twilio's error code when it gives one. A SID this app did not send is `unknown` and changes nothing.
 */
export async function recordTwilioStatus(db: Database, input: { sid: string; status: string; errorCode: string | null }, now: number): Promise<StatusResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: smsMessages.id, twilioStatus: smsMessages.twilioStatus, errorCode: smsMessages.errorCode })
      .from(smsMessages)
      .where(eq(smsMessages.twilioSid, input.sid))
      .limit(1)
      .for('update');
    if (!row) return 'unknown';
    const next = nextTwilioStatus(row.twilioStatus, input.status);
    if (next === row.twilioStatus) return 'unchanged';
    await tx
      .update(smsMessages)
      .set({ twilioStatus: next, statusAt: now, errorCode: input.errorCode ?? row.errorCode })
      .where(eq(smsMessages.id, row.id));
    return 'updated';
  });
}
