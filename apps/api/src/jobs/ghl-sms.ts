// A learner's SMS opt-in, copied into GoHighLevel (D-285): on consent, the contact's number and
// `sms-consent`; on an opt-out, `sms-consent` removed. Same claim, lease, backoff and failure rules as the
// sign-in loop (ghl-logins.ts), on the same tick.
//
// D-286: then a second pass, the same way, over the consents given on public sign-up forms
// (`sms_form_consents`, the /ai101 waitlist today): the contact's number and `sms-consent`. A form consent
// that an opt-out on /learn/account has since withdrawn (the same address, opted out after it) is marked
// done without a call, so a re-send can never put the tag back on someone who said no.
//
// NOTHING ON THE SAVE PATH. `PUT /api/me/sms` stores the consent and marks the row due; this loop does the
// copying. A GHL outage, a bad token or a refused request is logged and retried here, and can never fail,
// delay or undo a learner's save.
//
// ONE LOCATION ONLY. The loop runs only when `GHL_LOCATION_ID` is Amplified Impact's own sub-account
// (`SMS_GHL_LOCATION`), an allow-list rather than a block-list: any other location, whatever it is, gets
// nothing, and the rows wait in the database until the configuration names this one. No workflow is ever
// started, edited or published from here; workflows that filter on `sms-consent` react to the tag on
// their own.
//
// PRIVACY: user ids, counts and status codes in the log; never a name, an email address or a number.

import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { smsConsents, smsFormConsents, users } from '../db/schema';
import { clock } from '../lib/clock';
import { syncSmsContact, syncStamp } from '../integrations/ghl';
import type { Fetch, GhlConfig, GhlFailureKind } from '../integrations/ghl';
import { BACKOFF_MS, BATCH, MAX_ATTEMPTS, SYSTEMIC_PAUSE_MS, UNAUTHORIZED_PAUSE_MS, claimSet, dueWhere } from './ghl-sync';
import type { GhlSyncLog, GhlSyncRun } from './ghl-sync';

/** Amplified Impact's own GoHighLevel sub-account: the only location an SMS consent is copied to. */
export const SMS_GHL_LOCATION = 'zOlf5CRngJoWhUnZRHvn';

const SYSTEMIC: ReadonlySet<GhlFailureKind> = new Set(['unauthorized', 'rate-limited', 'server', 'timeout', 'network']);

interface ClaimedSms {
  user_id: string;
  email: string;
  name: string | null;
  phone: string | null;
  sms_consent: boolean;
  revision: number;
  ghl_attempts: number;
  updated_at: string | number;
}

/**
 * Claim the due rows: a consent or an opt-out GoHighLevel has not heard about (a number given without consent
 * is never due, so it never leaves the database), for a learner who still exists.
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
            and (sms_consent or opted_out_at is not null)
            and (ghl_next_attempt_at is null or ghl_next_attempt_at <= ${now})
          order by updated_at, user_id
          limit ${batch}
          for update skip locked)
    returning c.user_id, u.email, u.name, c.phone, c.sms_consent, c.revision, c.ghl_attempts, c.updated_at`)) as unknown as ClaimedSms[];
  return [...rows].sort((a, b) => Number(a.updated_at) - Number(b.updated_at) || (a.user_id < b.user_id ? -1 : 1));
}

const errorCode = (r: { kind: GhlFailureKind; status?: number; step: string }): string =>
  `${r.step}:${r.kind}${r.status === undefined ? '' : `:${r.status}`}`;

/** Only the row as it was claimed: a save since then has its own sync coming, and this one says nothing about it. */
const asClaimed = (row: ClaimedSms) => and(eq(smsConsents.userId, row.user_id), eq(smsConsents.revision, Number(row.revision)));

interface ClaimedFormSms {
  id: string | number;
  email: string;
  name: string | null;
  phone: string;
  ghl_attempts: number;
  consent_at: string | number;
  /** An opt-out on /learn/account, by the same address, after this consent. */
  withdrawn: boolean;
}

/**
 * D-286: claim the due form consents, as `claimDueSms` does. Each row is a consent and never changes, so a
 * claimed row is marked by its id alone. `withdrawn` says whether a learner with the same address has opted
 * out since (their row says no now, and its opt-out is later than this consent).
 */
export async function claimDueFormSms(db: Database, now: number, batch: number = BATCH, stamp: string | null = null): Promise<ClaimedFormSms[]> {
  const rows = (await db.execute(sql`
    update ${smsFormConsents} f
       set ${claimSet(now)}
     where f.id in (
       select id from ${smsFormConsents}
        where ${dueWhere(stamp)}
          and (ghl_next_attempt_at is null or ghl_next_attempt_at <= ${now})
        order by consent_at, id
        limit ${batch}
        for update skip locked)
    returning f.id, f.email, f.name, f.phone, f.ghl_attempts, f.consent_at,
              exists (select 1 from ${smsConsents} c join ${users} u on u.id = c.user_id
                       where lower(u.email) = lower(f.email) and not c.sms_consent and c.opted_out_at > f.consent_at) as withdrawn`)) as unknown as ClaimedFormSms[];
  return [...rows].sort((a, b) => Number(a.consent_at) - Number(b.consent_at) || Number(a.id) - Number(b.id));
}

/** One pass over the due opt-ins and opt-outs. The same shape of result as the other loops. */
export async function runGhlSmsSync(options: { db: Database; log: GhlSyncLog; config: GhlConfig; fetch?: Fetch }): Promise<GhlSyncRun> {
  const { db, log, config } = options;
  if (config.locationId !== SMS_GHL_LOCATION) {
    const [waiting] = (await db.execute(sql`select
        (select count(*)::int from ${smsConsents} where ghl_synced_at is null and (sms_consent or opted_out_at is not null))
      + (select count(*)::int from ${smsFormConsents} where ghl_synced_at is null) as n`)) as unknown as { n: number }[];
    if (waiting && waiting.n > 0) log.warn({ waiting: waiting.n }, 'SMS consents were not copied: GHL_LOCATION_ID is not Amplified Impact’s location; they wait in the database');
    return { ran: false, claimed: 0, synced: 0, created: 0, failed: 0, gaveUp: 0 };
  }
  const run: GhlSyncRun = { ran: true, claimed: 0, synced: 0, created: 0, failed: 0, gaveUp: 0 };
  const stamp = syncStamp(config);
  const rows = await claimDueSms(db, clock.now(), BATCH, stamp);
  run.claimed = rows.length;
  const fetchOption = options.fetch ? { fetch: options.fetch } : {};

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const result = await syncSmsContact({ email: row.email, name: row.name, phone: row.phone, smsConsent: row.sms_consent }, { config, ...fetchOption });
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

/** D-286: the second pass, over `sms_form_consents`, with the first pass's rules, adding to its counts. */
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
    if (row.withdrawn) {
      // Said no since, on /learn/account: nothing to copy, and the tag stays off.
      await db.update(smsFormConsents).set({ ghlSyncedAt: clock.now(), ghlError: null, ghlNextAttemptAt: null, ghlSyncStamp: stamp }).where(byId(row));
      continue;
    }
    const result = await syncSmsContact({ email: row.email, name: row.name, phone: row.phone, smsConsent: true }, { config, ...fetchOption });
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

async function deferSms(db: Database, ids: readonly string[], until: number, error: string): Promise<void> {
  for (const id of ids) {
    await db
      .update(smsConsents)
      .set({ ghlAttempts: sql`greatest(${smsConsents.ghlAttempts} - 1, 0)`, ghlNextAttemptAt: until, ghlError: error })
      .where(eq(smsConsents.userId, id));
  }
}
