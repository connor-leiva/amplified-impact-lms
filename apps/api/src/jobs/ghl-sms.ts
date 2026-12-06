// A learner's SMS opt-in, copied into GoHighLevel (D-285), box by box since D-288: box 1 (reminders and updates)
// is `sms-consent`, box 2 (offers and promotions) is `sms-marketing-consent`. A consent to a box puts the contact's
// number and that box's tag on; an opt-out of a box takes that box's tag off; a box never ticked is left alone.
// Same claim, lease, backoff and failure rules as the sign-in loop (ghl-logins.ts), on the same tick.
//
// D-287: then a second pass, the same way, over the submissions of public forms with the boxes
// (`sms_form_consents`: the /ai101 waitlist and the AI Accelerator's pre-checkout page): the contact's number and
// each ticked box's tag. A form never takes a tag off (an unticked box is not an opt-out), and a submission with
// nothing ticked is never due. A ticked box that an opt-out of the same box on /learn/account has since withdrawn
// (the same address, opted out after it) is left off, and a row with nothing left to add is marked done without a
// call, so a re-send can never put a tag back on someone who said no.
//
// NOTHING ON THE SAVE PATH. `PUT /api/me/sms` stores the consent and marks the row due; this loop does the
// copying. A GHL outage, a bad token or a refused request is logged and retried here, and can never fail,
// delay or undo a learner's save.
//
// ONE LOCATION ONLY. The loop runs only when `GHL_LOCATION_ID` is Amplified Impact's own sub-account
// (`SMS_GHL_LOCATION`), an allow-list rather than a block-list: any other location, whatever it is, gets
// nothing, and the rows wait in the database until the configuration names this one. No workflow is ever
// started, edited or published from here; workflows that filter on `sms-consent` or `sms-marketing-consent`
// react to the tags on their own.
//
// D-290: and first of all, a pass over the numbers that replied STOP or START (`sms_opt_outs`, written by Twilio's
// inbound webhook). A STOP puts `sms-optout` on and turns SMS DND on; a START that was honored (the number had a
// consent on record) takes both off. The contact is found by each address on record for that number (any
// `sms_consents` or `sms_form_consents` row with it, ticked or not), never by sending the number: a number with no
// address on record has no contact here, and nothing is written. The consent tags are not touched. It runs first, so
// an opt-out never waits behind consent rows, and an outage during it leaves the other passes for the next tick.
//
// PRIVACY: user ids, counts and status codes in the log; never a name, an email address or a number (a number is
// masked to its last four digits).

import { and, eq, sql } from 'drizzle-orm';
import { maskSmsPhone } from '@ai/core/sms-messaging';
import type { Database } from '../db/client';
import { smsConsents, smsFormConsents, smsOptOuts, users } from '../db/schema';
import { clock } from '../lib/clock';
import { syncSmsContact, syncSmsOptOut, syncStamp } from '../integrations/ghl';
import type { Fetch, GhlConfig, GhlFailureKind, SmsTagAction } from '../integrations/ghl';
import { BACKOFF_MS, BATCH, MAX_ATTEMPTS, SYSTEMIC_PAUSE_MS, UNAUTHORIZED_PAUSE_MS, claimSet, dueWhere } from './ghl-sync';
import type { GhlSyncLog, GhlSyncRun } from './ghl-sync';

/** Amplified Impact's own GoHighLevel sub-account: the only location an SMS consent is copied to. */
export const SMS_GHL_LOCATION = 'zOlf5CRngJoWhUnZRHvn';

/** A learner's row GoHighLevel should hear about: a consent or an opt-out of either box. */
const LEARNER_SMS_DUE = sql`(sms_consent or opted_out_at is not null or marketing_consent or marketing_opted_out_at is not null)`;
/** A form submission GoHighLevel should hear about: one with a ticked box. Nothing ticked never leaves the database. */
const FORM_SMS_DUE = sql`(program_consent or marketing_consent)`;

const SYSTEMIC: ReadonlySet<GhlFailureKind> = new Set(['unauthorized', 'rate-limited', 'server', 'timeout', 'network']);

interface ClaimedSms {
  user_id: string;
  email: string;
  name: string | null;
  phone: string | null;
  sms_consent: boolean;
  opted_out_at: string | number | null;
  marketing_consent: boolean;
  marketing_opted_out_at: string | number | null;
  revision: number;
  ghl_attempts: number;
  updated_at: string | number;
}

/**
 * Claim the due rows: a consent or an opt-out of either box GoHighLevel has not heard about (a number given
 * without consent is never due, so it never leaves the database), for a learner who still exists.
 */
export async function claimDueSms(db: Database, now: number, batch: number = BATCH, stamp: string | null = null): Promise<ClaimedSms[]> {
  const rows = (await db.execute(sql`
    update ${smsConsents} c
       set ${claimSet(now)}
      from ${users} u
     where u.id = c.user_id
       and c.user_id in (
         select user_id from ${smsConsents}
          where ${dueWhere(stamp)}
            and ${LEARNER_SMS_DUE}
            and (ghl_next_attempt_at is null or ghl_next_attempt_at <= ${now})
          order by updated_at, user_id
          limit ${batch}
          for update skip locked)
    returning c.user_id, u.email, u.name, c.phone, c.sms_consent, c.opted_out_at, c.marketing_consent, c.marketing_opted_out_at,
              c.revision, c.ghl_attempts, c.updated_at`)) as unknown as ClaimedSms[];
  return [...rows].sort((a, b) => Number(a.updated_at) - Number(b.updated_at) || (a.user_id < b.user_id ? -1 : 1));
}

const errorCode = (r: { kind: GhlFailureKind; status?: number; step: string }): string =>
  `${r.step}:${r.kind}${r.status === undefined ? '' : `:${r.status}`}`;

/** A box's tag on a learner's contact: on with a consent, off after an opt-out, untouched if never ticked. */
const learnerAction = (consent: boolean, optedOutAt: string | number | null): SmsTagAction =>
  consent ? 'add' : optedOutAt !== null ? 'remove' : 'leave';

/** Only the row as it was claimed: a save since then has its own sync coming, and this one says nothing about it. */
const asClaimed = (row: ClaimedSms) => and(eq(smsConsents.userId, row.user_id), eq(smsConsents.revision, Number(row.revision)));

interface ClaimedFormSms {
  id: string | number;
  email: string;
  name: string | null;
  phone: string | null;
  program_consent: boolean;
  marketing_consent: boolean;
  ghl_attempts: number;
  consent_at: string | number;
  /** An opt-out of box 1 on /learn/account, by the same address, after this submission. */
  program_withdrawn: boolean;
  /** An opt-out of box 2 on /learn/account, by the same address, after this submission. */
  marketing_withdrawn: boolean;
}

/**
 * D-287, D-288: claim the due form submissions (one with a ticked box), as `claimDueSms` does. A row never changes
 * once written, so a claimed row is marked by its id alone. Each `*_withdrawn` says whether a learner with the same
 * address has opted out of that box since (their row says no to it now, and its opt-out is later than this row).
 */
export async function claimDueFormSms(db: Database, now: number, batch: number = BATCH, stamp: string | null = null): Promise<ClaimedFormSms[]> {
  const rows = (await db.execute(sql`
    update ${smsFormConsents} f
       set ${claimSet(now)}
     where f.id in (
       select id from ${smsFormConsents}
        where ${dueWhere(stamp)}
          and ${FORM_SMS_DUE}
          and (ghl_next_attempt_at is null or ghl_next_attempt_at <= ${now})
        order by consent_at, id
        limit ${batch}
        for update skip locked)
    returning f.id, f.email, f.name, f.phone, f.program_consent, f.marketing_consent, f.ghl_attempts, f.consent_at,
              exists (select 1 from ${smsConsents} c join ${users} u on u.id = c.user_id
                       where lower(u.email) = lower(f.email) and not c.sms_consent and c.opted_out_at > f.consent_at) as program_withdrawn,
              exists (select 1 from ${smsConsents} c join ${users} u on u.id = c.user_id
                       where lower(u.email) = lower(f.email) and not c.marketing_consent and c.marketing_opted_out_at > f.consent_at) as marketing_withdrawn`)) as unknown as ClaimedFormSms[];
  return [...rows].sort((a, b) => Number(a.consent_at) - Number(b.consent_at) || Number(a.id) - Number(b.id));
}

/** One pass over the due opt-ins and opt-outs. The same shape of result as the other loops. */
export async function runGhlSmsSync(options: { db: Database; log: GhlSyncLog; config: GhlConfig; fetch?: Fetch }): Promise<GhlSyncRun> {
  const { db, log, config } = options;
  if (config.locationId !== SMS_GHL_LOCATION) {
    const [waiting] = (await db.execute(sql`select
        (select count(*)::int from ${smsConsents} where ghl_synced_at is null and ${LEARNER_SMS_DUE})
      + (select count(*)::int from ${smsFormConsents} where ghl_synced_at is null and ${FORM_SMS_DUE})
      + (select count(*)::int from ${smsOptOuts} where ghl_synced_at is null) as n`)) as unknown as { n: number }[];
    if (waiting && waiting.n > 0) log.warn({ waiting: waiting.n }, 'SMS consents were not copied: GHL_LOCATION_ID is not Amplified Impact’s location; they wait in the database');
    return { ran: false, claimed: 0, synced: 0, created: 0, failed: 0, gaveUp: 0 };
  }
  const run: GhlSyncRun = { ran: true, claimed: 0, synced: 0, created: 0, failed: 0, gaveUp: 0 };
  const stamp = syncStamp(config);
  const fetchOption = options.fetch ? { fetch: options.fetch } : {};
  // D-290: STOP and START first. GoHighLevel down or refusing the token: the other passes wait for the next tick.
  await syncOptOuts(db, log, config, stamp, fetchOption, run);
  if (run.paused) return run;
  const rows = await claimDueSms(db, clock.now(), BATCH, stamp);
  run.claimed += rows.length;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const contact = {
      email: row.email,
      name: row.name,
      phone: row.phone,
      program: learnerAction(row.sms_consent, row.opted_out_at),
      marketing: learnerAction(row.marketing_consent, row.marketing_opted_out_at),
    };
    const result = await syncSmsContact(contact, { config, ...fetchOption });
    const now = clock.now();

    if (result.ok) {
      await db
        .update(smsConsents)
        .set({ ghlContactId: result.contactId, ghlSyncedAt: now, ghlError: null, ghlNextAttemptAt: null, ghlSyncStamp: stamp })
        .where(asClaimed(row));
      run.synced += 1;
      if (result.created) run.created += 1;
      if (result.tagsDropped.length) log.error({ user: row.user_id, contact: result.contactId, dropped: result.tagsDropped }, 'GHL dropped tags this learner already had; restore them in GHL');
      continue;
    }

    if (SYSTEMIC.has(result.kind)) {
      const pause = result.kind === 'unauthorized' ? UNAUTHORIZED_PAUSE_MS : SYSTEMIC_PAUSE_MS;
      const deferred = rows.slice(i).map((r) => r.user_id);
      await deferSms(db, deferred, now + pause, errorCode(result));
      run.paused = { kind: result.kind, ...(result.status === undefined ? {} : { status: result.status }), rowsDeferred: deferred.length };
      log.warn({ kind: result.kind, status: result.status, deferred: deferred.length }, 'GHL unavailable for SMS consents; paused, nothing lost');
      break;
    }

    const attempts = row.ghl_attempts;
    const gaveUp = attempts >= MAX_ATTEMPTS;
    await db
      .update(smsConsents)
      .set({ ghlError: errorCode(result), ghlNextAttemptAt: gaveUp ? null : now + BACKOFF_MS[attempts - 1]! })
      .where(asClaimed(row));
    run.failed += 1;
    if (gaveUp) run.gaveUp += 1;
    log[gaveUp ? 'error' : 'warn']({ user: row.user_id, kind: result.kind, status: result.status, attempts }, 'GHL refused an SMS consent');
  }
  // GoHighLevel is down or refusing the token: the form consents wait for the next tick, untouched.
  if (run.paused) return run;
  await syncFormConsents(db, log, config, stamp, fetchOption, run);
  return run;
}

/** D-287: the second pass, over `sms_form_consents`, with the first pass's rules, adding to its counts. */
async function syncFormConsents(
  db: Database,
  log: GhlSyncLog,
  config: GhlConfig,
  stamp: string,
  fetchOption: { fetch?: Fetch },
  run: GhlSyncRun,
): Promise<void> {
  const rows = await claimDueFormSms(db, clock.now(), BATCH, stamp);
  run.claimed += rows.length;
  const byId = (row: ClaimedFormSms) => eq(smsFormConsents.id, Number(row.id));

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    // A form only ever adds: a ticked box that no later opt-out of the same box has withdrawn. Never `remove`.
    const program: SmsTagAction = row.program_consent && !row.program_withdrawn ? 'add' : 'leave';
    const marketing: SmsTagAction = row.marketing_consent && !row.marketing_withdrawn ? 'add' : 'leave';
    if (program === 'leave' && marketing === 'leave') {
      // Said no since, on /learn/account, to each box ticked here: nothing to copy, and the tags stay off.
      await db.update(smsFormConsents).set({ ghlSyncedAt: clock.now(), ghlError: null, ghlNextAttemptAt: null, ghlSyncStamp: stamp }).where(byId(row));
      continue;
    }
    const result = await syncSmsContact({ email: row.email, name: row.name, phone: row.phone, program, marketing }, { config, ...fetchOption });
    const now = clock.now();

    if (result.ok) {
      await db
        .update(smsFormConsents)
        .set({ ghlContactId: result.contactId, ghlSyncedAt: now, ghlError: null, ghlNextAttemptAt: null, ghlSyncStamp: stamp })
        .where(byId(row));
      run.synced += 1;
      if (result.created) run.created += 1;
      if (result.tagsDropped.length) log.error({ formConsent: Number(row.id), contact: result.contactId, dropped: result.tagsDropped }, 'GHL dropped tags this contact already had; restore them in GHL');
      continue;
    }

    if (SYSTEMIC.has(result.kind)) {
      const pause = result.kind === 'unauthorized' ? UNAUTHORIZED_PAUSE_MS : SYSTEMIC_PAUSE_MS;
      const deferred = rows.slice(i).map((r) => Number(r.id));
      for (const id of deferred) {
        await db
          .update(smsFormConsents)
          .set({ ghlAttempts: sql`greatest(${smsFormConsents.ghlAttempts} - 1, 0)`, ghlNextAttemptAt: now + pause, ghlError: errorCode(result) })
          .where(eq(smsFormConsents.id, id));
      }
      run.paused = { kind: result.kind, ...(result.status === undefined ? {} : { status: result.status }), rowsDeferred: deferred.length };
      log.warn({ kind: result.kind, status: result.status, deferred: deferred.length }, 'GHL unavailable for SMS form consents; paused, nothing lost');
      return;
    }

    const attempts = row.ghl_attempts;
    const gaveUp = attempts >= MAX_ATTEMPTS;
    await db
      .update(smsFormConsents)
      .set({ ghlError: errorCode(result), ghlNextAttemptAt: gaveUp ? null : now + BACKOFF_MS[attempts - 1]! })
      .where(byId(row));
    run.failed += 1;
    if (gaveUp) run.gaveUp += 1;
    log[gaveUp ? 'error' : 'warn']({ formConsent: Number(row.id), kind: result.kind, status: result.status, attempts }, 'GHL refused an SMS form consent');
  }
}

interface ClaimedOptOut {
  phone: string;
  opted_out: boolean;
  revision: number;
  ghl_attempts: number;
  updated_at: string | number;
  /** Every address on record for this number, lower case, each once. */
  emails: string[] | null;
}

/**
 * D-290: claim the numbers whose STOP or START GoHighLevel has not heard about, as `claimDueSms` does, each with every
 * address on record for it: a learner's (`sms_consents` with that number) and each form submission's
 * (`sms_form_consents` with that number), ticked or not.
 */
export async function claimDueOptOuts(db: Database, now: number, batch: number = BATCH, stamp: string | null = null): Promise<ClaimedOptOut[]> {
  const rows = (await db.execute(sql`
    update ${smsOptOuts} o
       set ${claimSet(now)}
     where o.phone in (
       select phone from ${smsOptOuts}
        where ${dueWhere(stamp)}
          and (ghl_next_attempt_at is null or ghl_next_attempt_at <= ${now})
        order by updated_at, phone
        limit ${batch}
        for update skip locked)
    returning o.phone, o.opted_out, o.revision, o.ghl_attempts, o.updated_at,
              array(select distinct lower(x.email) from (
                       select u.email from ${smsConsents} c join ${users} u on u.id = c.user_id where c.phone = o.phone
                       union all
                       select f.email from ${smsFormConsents} f where f.phone = o.phone) x
                    order by 1) as emails`)) as unknown as ClaimedOptOut[];
  return [...rows].sort((a, b) => Number(a.updated_at) - Number(b.updated_at) || (a.phone < b.phone ? -1 : 1));
}

/** D-290: the opt-out pass. Each address on record for the number is marked; any failure retries the number whole. */
async function syncOptOuts(
  db: Database,
  log: GhlSyncLog,
  config: GhlConfig,
  stamp: string,
  fetchOption: { fetch?: Fetch },
  run: GhlSyncRun,
): Promise<void> {
  const rows = await claimDueOptOuts(db, clock.now(), BATCH, stamp);
  run.claimed += rows.length;
  // Only the row as it was claimed: a reply since then has its own sync coming.
  const asClaimed = (row: ClaimedOptOut) => and(eq(smsOptOuts.phone, row.phone), eq(smsOptOuts.revision, Number(row.revision)));

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const emails = row.emails ?? [];
    const where = { number: maskSmsPhone(row.phone), optedOut: row.opted_out };
    if (!emails.length) {
      await db.update(smsOptOuts).set({ ghlSyncedAt: clock.now(), ghlError: null, ghlNextAttemptAt: null, ghlSyncStamp: stamp }).where(asClaimed(row));
      log.info(where, 'GHL: no address on record for this number, so no contact to mark; nothing written');
      continue;
    }
    let contactId: string | null = null;
    let failure: Extract<Awaited<ReturnType<typeof syncSmsOptOut>>, { ok: false }> | null = null;
    for (const email of emails) {
      const result = await syncSmsOptOut({ email, optedOut: row.opted_out }, { config, ...fetchOption });
      if (!result.ok) {
        failure = result;
        break;
      }
      contactId ??= result.contactId;
      if (result.created) run.created += 1;
      if (result.tagsDropped.length) log.error({ ...where, contact: result.contactId, dropped: result.tagsDropped }, 'GHL dropped tags this contact already had; restore them in GHL');
    }
    const now = clock.now();

    if (failure === null) {
      await db
        .update(smsOptOuts)
        .set({ ghlContactId: contactId, ghlSyncedAt: now, ghlError: null, ghlNextAttemptAt: null, ghlSyncStamp: stamp })
        .where(asClaimed(row));
      run.synced += 1;
      continue;
    }

    if (SYSTEMIC.has(failure.kind)) {
      const pause = failure.kind === 'unauthorized' ? UNAUTHORIZED_PAUSE_MS : SYSTEMIC_PAUSE_MS;
      const deferred = rows.slice(i).map((r) => r.phone);
      for (const phone of deferred) {
        await db
          .update(smsOptOuts)
          .set({ ghlAttempts: sql`greatest(${smsOptOuts.ghlAttempts} - 1, 0)`, ghlNextAttemptAt: now + pause, ghlError: errorCode(failure) })
          .where(eq(smsOptOuts.phone, phone));
      }
      run.paused = { kind: failure.kind, ...(failure.status === undefined ? {} : { status: failure.status }), rowsDeferred: deferred.length };
      log.warn({ kind: failure.kind, status: failure.status, deferred: deferred.length }, 'GHL unavailable for SMS opt-outs; paused, nothing lost');
      return;
    }

    const attempts = row.ghl_attempts;
    const gaveUp = attempts >= MAX_ATTEMPTS;
    await db
      .update(smsOptOuts)
      .set({ ghlError: errorCode(failure), ghlNextAttemptAt: gaveUp ? null : now + BACKOFF_MS[attempts - 1]! })
      .where(asClaimed(row));
    run.failed += 1;
    if (gaveUp) run.gaveUp += 1;
    log[gaveUp ? 'error' : 'warn']({ ...where, kind: failure.kind, status: failure.status, step: failure.step, attempts }, 'GHL refused an SMS opt-out or opt-in');
  }
}

async function deferSms(db: Database, ids: readonly string[], until: number, error: string): Promise<void> {
  for (const id of ids) {
    await db
      .update(smsConsents)
      .set({ ghlAttempts: sql`greatest(${smsConsents.ghlAttempts} - 1, 0)`, ghlNextAttemptAt: until, ghlError: error })
      .where(eq(smsConsents.userId, id));
  }
}
