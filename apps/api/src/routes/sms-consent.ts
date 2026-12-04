// D-285: a learner's SMS opt-in, from the Profile card on /learn/account.
//
//   GET /api/me/sms   what is on record for the signed-in learner: the number, whether they are opted in, when,
//                     and the version of the consent words the form shows now
//   PUT /api/me/sms   a save: { phone, consent, version, sourceUrl }. `smsConsentChange` (@ai/core/sms-consent)
//                     decides what it does; this stores it, appends it to the history, and marks the row due for
//                     GoHighLevel when an opt-in or an opt-out changes what GHL should hold.
//
// The save never waits on GoHighLevel. The copy is made later by jobs/ghl-sms.ts, which logs and retries a
// failure on its own; nothing it does can refuse or undo a save. Consent is optional, and nothing else in the
// app (enrolling, buying, signing in, the course) reads it.
//
// The words stored are the server's own copy of what the form shows (`SMS_OPTIN.text`); the form names only
// their version, and a save naming another version is refused. The page is stored as its origin and path,
// never its query (which can carry tracking parameters), and only when it is one of this app's own origins.
//
// PRIVACY: nothing here logs a number.

import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { NO_SMS_CONSENT, SMS_OPTIN, smsConsentChange } from '@ai/core/sms-consent';
import type { SmsConsentState } from '@ai/core/sms-consent';
import { isOwnOrigin, requireJsonSameOrigin, requireSession, viewerOrThrow } from '../auth';
import { getDb } from '../db/client';
import type { Database } from '../db/client';
import { smsConsentEvents, smsConsents } from '../db/schema';
import { clock } from '../lib/clock';
import { TERMS_VERSION } from './ai101';

export const SMS_PATH = '/api/me/sms';

const putBody = z.strictObject({
  phone: z.string().max(100),
  consent: z.boolean(),
  version: z.string().max(100).nullable().optional(),
  sourceUrl: z.string().max(2000),
});

/** What the form reads. Never the words (the form has them) and never the GHL bookkeeping. */
export interface SmsRead {
  phone: string | null;
  consent: boolean;
  consentAt: number | null;
  optedOutAt: number | null;
  version: string;
}

const readOf = (s: SmsConsentState): SmsRead => ({ phone: s.phone, consent: s.consent, consentAt: s.consentAt, optedOutAt: s.optedOutAt, version: SMS_OPTIN.version });

async function onRecord(db: Database, userId: string): Promise<SmsConsentState | null> {
  const [row] = await db.select().from(smsConsents).where(eq(smsConsents.userId, userId)).limit(1);
  if (!row) return null;
  return {
    phone: row.phone,
    consent: row.smsConsent,
    consentAt: row.consentAt,
    consentText: row.consentText,
    consentTextVersion: row.consentTextVersion,
    termsVersion: row.termsVersion,
    sourceForm: row.sourceForm,
    sourceUrl: row.sourceUrl,
    optedOutAt: row.optedOutAt,
    optOutSource: row.optOutSource,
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
    if (!parsed.success) return reply.code(400).send({ error: 'Expected a JSON body of { phone, consent, version?, sourceUrl }.' });
    const sourceUrl = sourcePage(parsed.data.sourceUrl, (url) => isOwnOrigin(req, url));
    if (!sourceUrl) return reply.code(400).send({ error: 'Expected sourceUrl to be this page’s address.' });

    const db = getDb();
    const now = clock.now();
    const prev = await onRecord(db, actor.userId);
    const change = smsConsentChange(prev, { phone: parsed.data.phone, consent: parsed.data.consent, version: parsed.data.version ?? null }, { now, sourceUrl, termsVersion: TERMS_VERSION });
    if (change.kind === 'invalid') return reply.code(422).send({ error: change.error, field: change.field });
    if (change.kind === 'unchanged') return reply.code(200).send(readOf(change.state));

    const s = change.state;
    const values = {
      phone: s.phone,
      smsConsent: s.consent,
      consentAt: s.consentAt,
      consentText: s.consentText,
      consentTextVersion: s.consentTextVersion,
      termsVersion: s.termsVersion,
      sourceForm: s.sourceForm,
      sourceUrl: s.sourceUrl,
      optedOutAt: s.optedOutAt,
      optOutSource: s.optOutSource,
      updatedAt: now,
    };
    // An opt-in or an opt-out is due for GoHighLevel at once: a new revision, attempts from zero, no lease.
    const due = change.ghl
      ? { revision: sql`${smsConsents.revision} + 1`, ghlSyncedAt: null, ghlAttempts: 0, ghlNextAttemptAt: null, ghlError: null }
      : {};
    await db.transaction(async (tx) => {
      await tx
        .insert(smsConsents)
        .values({ userId: actor.userId, ...values, ...(change.ghl ? { revision: 1 } : {}) })
        .onConflictDoUpdate({ target: smsConsents.userId, set: { ...values, ...due } });
      await tx.insert(smsConsentEvents).values({
        userId: actor.userId,
        kind: change.event,
        at: now,
        phone: s.phone,
        consentText: change.event === 'opt_in' ? s.consentText : null,
        consentTextVersion: change.event === 'opt_in' ? s.consentTextVersion : null,
        termsVersion: change.event === 'opt_in' ? s.termsVersion : null,
        source: SMS_OPTIN.form,
        sourceUrl,
      });
    });
    return reply.code(200).send(readOf(s));
  });
}
