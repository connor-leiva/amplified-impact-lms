// D-285: a learner's SMS opt-in, from the Profile card on /learn/account. D-288: two boxes, each its own consent.
//
//   GET /api/me/sms   what is on record for the signed-in learner: the number, whether each box is opted in, when,
//                     and the version of the consent words the form shows now
//   PUT /api/me/sms   a save: { phone, consent, marketing, version, sourceUrl }, `consent` being box 1 (reminders
//                     and updates) and `marketing` box 2 (offers and promotions). `smsConsentChange`
//                     (@ai/core/sms-consent) decides what it does; this stores it, appends each box's opt-in or
//                     opt-out to the history, and marks the row due for GoHighLevel when one changes what GHL holds.
//
// A tab opened before the split sends no `marketing`. That reads as unticked: its one box covered both kinds of
// text, so unticking it withdraws both, and ticking it is refused as out of date (its version is v1).
//
// The save never waits on GoHighLevel. The copy is made later by jobs/ghl-sms.ts, which logs and retries a
// failure on its own; nothing it does can refuse or undo a save. Consent is optional, and nothing else in the
// app (enrolling, buying, signing in, the course) reads it.
//
// The words stored are the server's own copy of what the form shows (`SMS_OPTIN.program`, `.marketing`); the form names only
// their version, and a save naming another version is refused. The page is stored as its origin and path,
// never its query (which can carry tracking parameters), and only when it is one of this app's own origins.
//
// D-290: after a save that newly ticks a box, the opt-in confirmation text is queued and sent in the background
// (sms/messages.ts), once per number per box; the save never waits on it.
//
// PRIVACY: nothing here logs a number.

import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { NO_SMS_CONSENT, SMS_OPTIN, smsConsentChange } from '@ai/core/sms-consent';
import type { SmsBoxRecord, SmsConsentState } from '@ai/core/sms-consent';
import { isOwnOrigin, requireJsonSameOrigin, requireSession, viewerOrThrow } from '../auth';
import { getDb } from '../db/client';
import type { Database } from '../db/client';
import { smsConsentEvents, smsConsents } from '../db/schema';
import { clock } from '../lib/clock';
import { requestConfirmation } from '../sms/messages';
import { TERMS_VERSION } from './ai101';

export const SMS_PATH = '/api/me/sms';

const putBody = z.strictObject({
  phone: z.string().max(100),
  consent: z.boolean(),
  marketing: z.boolean().optional(),
  version: z.string().max(100).nullable().optional(),
  sourceUrl: z.string().max(2000),
});

/** What the form reads. Never the words (the form has them) and never the GHL bookkeeping. */
export interface SmsRead {
  phone: string | null;
  /** Box 1: reminders, replay links and program updates. */
  consent: boolean;
  consentAt: number | null;
  optedOutAt: number | null;
  /** Box 2: offers and promotions (D-288). */
  marketing: boolean;
  marketingAt: number | null;
  marketingOptedOutAt: number | null;
  version: string;
}

const readOf = (s: SmsConsentState): SmsRead => ({
  phone: s.phone,
  consent: s.program.consent,
  consentAt: s.program.consentAt,
  optedOutAt: s.program.optedOutAt,
  marketing: s.marketing.consent,
  marketingAt: s.marketing.consentAt,
  marketingOptedOutAt: s.marketing.optedOutAt,
  version: SMS_OPTIN.version,
});

type SmsColumns = Partial<typeof smsConsents.$inferInsert>;

async function onRecord(db: Database, userId: string): Promise<SmsConsentState | null> {
  const [row] = await db.select().from(smsConsents).where(eq(smsConsents.userId, userId)).limit(1);
  if (!row) return null;
  return {
    phone: row.phone,
    program: {
      consent: row.smsConsent,
      consentAt: row.consentAt,
      consentText: row.consentText,
      consentTextVersion: row.consentTextVersion,
      termsVersion: row.termsVersion,
      sourceForm: row.sourceForm,
      sourceUrl: row.sourceUrl,
      optedOutAt: row.optedOutAt,
      optOutSource: row.optOutSource,
    },
    marketing: {
      consent: row.marketingConsent,
      consentAt: row.marketingConsentAt,
      consentText: row.marketingConsentText,
      consentTextVersion: row.marketingConsentTextVersion,
      termsVersion: row.marketingTermsVersion,
      sourceForm: row.marketingSourceForm,
      sourceUrl: row.marketingSourceUrl,
      optedOutAt: row.marketingOptedOutAt,
      optOutSource: row.marketingOptOutSource,
    },
  };
}

/** Each box's record as the row's columns: box 1 in the original ones, box 2 in `marketing_*`. */
function columnsOf(s: SmsConsentState): SmsColumns {
  const p: SmsBoxRecord = s.program;
  const m: SmsBoxRecord = s.marketing;
  return {
    phone: s.phone,
    smsConsent: p.consent,
    consentAt: p.consentAt,
    consentText: p.consentText,
    consentTextVersion: p.consentTextVersion,
    termsVersion: p.termsVersion,
    sourceForm: p.sourceForm,
    sourceUrl: p.sourceUrl,
    optedOutAt: p.optedOutAt,
    optOutSource: p.optOutSource,
    marketingConsent: m.consent,
    marketingConsentAt: m.consentAt,
    marketingConsentText: m.consentText,
    marketingConsentTextVersion: m.consentTextVersion,
    marketingTermsVersion: m.termsVersion,
    marketingSourceForm: m.sourceForm,
    marketingSourceUrl: m.sourceUrl,
    marketingOptedOutAt: m.optedOutAt,
    marketingOptOutSource: m.optOutSource,
  };
}

/** The page the form was on, as origin and path, or null when it isn't one of this app's own (http or https). */
export function sourcePage(raw: string, isOwn: (url: string) => boolean): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!isOwn(url.href)) return null;
  return `${url.origin}${url.pathname}`;
}

export function registerSmsConsentRoutes(app: FastifyInstance): void {
  app.get(SMS_PATH, { preHandler: requireSession }, async (req, reply): Promise<FastifyReply> => {
    const { actor } = viewerOrThrow(req);
    reply.header('cache-control', 'no-store');
    if (actor.kind !== 'learner') return reply.code(403).send({ error: 'Texts are for learners.' });
    return reply.code(200).send(readOf((await onRecord(getDb(), actor.userId)) ?? NO_SMS_CONSENT));
  });

  app.put(SMS_PATH, { preHandler: [requireSession, requireJsonSameOrigin] }, async (req, reply): Promise<FastifyReply> => {
    const { actor } = viewerOrThrow(req);
    reply.header('cache-control', 'no-store');
    if (actor.kind !== 'learner') return reply.code(403).send({ error: 'Texts are for learners.' });
    const parsed = putBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Expected a JSON body of { phone, consent, marketing?, version?, sourceUrl }.' });
    const sourceUrl = sourcePage(parsed.data.sourceUrl, (url) => isOwnOrigin(req, url));
    if (!sourceUrl) return reply.code(400).send({ error: 'Expected sourceUrl to be this page’s address.' });

    const db = getDb();
    const now = clock.now();
    const prev = await onRecord(db, actor.userId);
    const input = { phone: parsed.data.phone, program: parsed.data.consent, marketing: parsed.data.marketing ?? false, version: parsed.data.version ?? null };
    const change = smsConsentChange(prev, input, { now, sourceUrl, termsVersion: TERMS_VERSION });
    if (change.kind === 'invalid') return reply.code(422).send({ error: change.error, field: change.field });
    if (change.kind === 'unchanged') return reply.code(200).send(readOf(change.state));

    const s = change.state;
    const values = { ...columnsOf(s), updatedAt: now };
    // An opt-in or an opt-out is due for GoHighLevel at once: a new revision, attempts from zero, no lease.
    const due = change.ghl
      ? { revision: sql`${smsConsents.revision} + 1`, ghlSyncedAt: null, ghlAttempts: 0, ghlNextAttemptAt: null, ghlError: null }
      : {};
    await db.transaction(async (tx) => {
      await tx
        .insert(smsConsents)
        .values({ userId: actor.userId, ...values, ...(change.ghl ? { revision: 1 } : {}) })
        .onConflictDoUpdate({ target: smsConsents.userId, set: { ...values, ...due } });
      // One history row per box that changed (or one for a number changed): each opt-in with that box's words.
      await tx.insert(smsConsentEvents).values(
        change.steps.map((step) => {
          const box = step.box === null ? null : s[step.box];
          const optIn = step.kind === 'opt_in' && box !== null;
          return {
            userId: actor.userId,
            kind: step.kind,
            box: step.box,
            at: now,
            phone: s.phone,
            consentText: optIn ? box.consentText : null,
            consentTextVersion: optIn ? box.consentTextVersion : null,
            termsVersion: optIn ? box.termsVersion : null,
            source: SMS_OPTIN.form,
            sourceUrl,
          };
        }),
      );
    });
    // D-290: the opt-in confirmation for each box this save newly ticked, in the background; never awaited here. An
    // unticked box is an opt-out of that box alone (as above), never a STOP: the number is not opted out of anything.
    const ticked = (box: 'program' | 'marketing') => change.steps.some((step) => step.kind === 'opt_in' && step.box === box);
    requestConfirmation(
      { phone: s.phone, program: ticked('program'), marketing: ticked('marketing'), sourceForm: SMS_OPTIN.form, sourceUrl, consentTable: 'sms_consents', consentId: actor.userId },
      req.log,
    );
    return reply.code(200).send(readOf(s));
  });
}
