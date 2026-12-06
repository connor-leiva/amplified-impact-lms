// Revenue › Lead Magnets (D-291): first-party attribution for the five free skills Spring promotes.
//
// Three writers, all of them ours and none of them GoHighLevel's or ManyChat's:
//   1. `POST /api/lead-magnets/visit`, which a free-skill page's own script sends once per view
//      (apps/web/src/guides/lead-visit.ts, and its copy for /voice-profile in src/ai101/). Open, like the opt-ins beside
//      it (D-028): a page visitor has no session. It takes a random browser id, the page and the link's tags, and stores
//      no IP, user agent, name or address. A same-origin JSON body, its own rate limit and a 30-minute reload guard stand
//      in for the session.
//   2. The opt-in itself (routes/ai101.ts): the row it stores carries its first touch, the browser's first tags when that
//      browser is on record and else the tags on the page the form was sent from (the Referer), which covers a form
//      sent with no script.
//   3. A learner's first touch (`user_first_touch`), copied once from that learner's earliest attributed opt-in, when an
//      opt-in matches an existing learner and again at each sign-in (auth/sessions.ts) for the learner it made later.
//
// Nothing here ever fails an opt-in or a sign-in: attribution is the page's business, not the visitor's.
import { z } from 'zod';
import { and, asc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { programDay } from '@ai/core/console-usage';
import {
  LEAD_MAGNET_PAGES,
  NO_TAGS,
  SRC_MAX,
  VISIT_WINDOW_MS,
  cleanTag,
  hasTags,
  isLeadMagnetPage,
  isVisitorId,
  referrerHost,
  tagsFromBody,
  tagsFromQuery,
} from '@ai/core/lead-attribution';
import type { UtmTags } from '@ai/core/lead-attribution';
import { requireJsonSameOrigin } from '../auth';
import type { Database } from '../db/client';
import { getDb } from '../db/client';
import { ai101Waitlist, leadVisitors, leadVisits, userFirstTouch, users } from '../db/schema';
import { clock } from '../lib/clock';

export const LEAD_MAGNET_PATHS = { visit: '/api/lead-magnets/visit' } as const;

/** One page view a second is plenty for a person; a burst past this is not a person. Per IP, like every open route. */
export const VISIT_RATE_MAX = 60;
export const VISIT_RATE_WINDOW = '1 minute';
const VISIT_BODY_LIMIT = 4 * 1024;

const text = z.string().nullish();
const visitBody = z.object({ vid: text, page: text, utmSource: text, utmMedium: text, utmCampaign: text, utmContent: text, src: text, ref: text });

/** The host this request was sent to, so a click within the site is not recorded as a referring site. */
const ownHost = (req: Pick<FastifyRequest, 'headers'>): string => (req.headers.host ?? '').toLowerCase().split(':')[0] ?? '';

/**
 * Record one view: the browser (its first touch written once, `last_seen_at` moved after that) and the visit, unless the
 * same browser opened the same page within `VISIT_WINDOW_MS` (a reload, the back button).
 */
export async function recordVisit(
  db: Database,
  v: { vid: string; page: string; tags: UtmTags; src: string | null; referrer: string | null },
  now: number,
): Promise<{ recorded: boolean }> {
  return db.transaction(async (tx) => {
    await tx
      .insert(leadVisitors)
      .values({
        id: v.vid,
        firstSeenAt: now,
        lastSeenAt: now,
        firstPage: v.page,
        firstUtmSource: v.tags.utmSource,
        firstUtmMedium: v.tags.utmMedium,
        firstUtmCampaign: v.tags.utmCampaign,
        firstUtmContent: v.tags.utmContent,
        firstSrc: v.src,
        firstReferrer: v.referrer,
      })
      .onConflictDoUpdate({ target: leadVisitors.id, set: { lastSeenAt: sql`greatest(${leadVisitors.lastSeenAt}, ${now})` } });
    const [recent] = await tx
      .select({ id: leadVisits.id })
      .from(leadVisits)
      .where(and(eq(leadVisits.visitorId, v.vid), eq(leadVisits.page, v.page), gt(leadVisits.at, now - VISIT_WINDOW_MS), lte(leadVisits.at, now)))
      .limit(1);
    if (recent) return { recorded: false };
    await tx.insert(leadVisits).values({ at: now, day: programDay(now), visitorId: v.vid, page: v.page, ...v.tags, src: v.src, referrer: v.referrer });
    return { recorded: true };
  });
}

/** An opt-in's first touch, as `ai101_waitlist` stores it. */
export interface SignUpAttribution extends UtmTags {
  visitorId: string | null;
}

export const NO_ATTRIBUTION: SignUpAttribution = { visitorId: null, ...NO_TAGS };

/** The query string of the page a form was sent from, when the Referer is this same site. */
function refererQuery(req: Pick<FastifyRequest, 'headers'>): string | null {
  const ref = req.headers.referer;
  if (typeof ref !== 'string' || ref === '') return null;
  try {
    const url = new URL(ref);
    return url.hostname.toLowerCase() === ownHost(req) ? url.search : null;
  } catch {
    return null;
  }
}

/**
 * An opt-in's first touch: the browser's first tags when that browser is on record; else the tags the page's script
 * sent; else the tags in the address of the page the form was sent from. Never throws.
 */
export async function signUpAttribution(db: Database, body: Record<string, unknown>, req: Pick<FastifyRequest, 'headers'>): Promise<SignUpAttribution> {
  const vid = isVisitorId(body.vid) ? body.vid : null;
  let known: UtmTags | null = null;
  if (vid !== null) {
    try {
      const [row] = await db
        .select({ utmSource: leadVisitors.firstUtmSource, utmMedium: leadVisitors.firstUtmMedium, utmCampaign: leadVisitors.firstUtmCampaign, utmContent: leadVisitors.firstUtmContent })
        .from(leadVisitors)
        .where(eq(leadVisitors.id, vid))
        .limit(1);
      known = row ?? null;
    } catch {
      known = null;
    }
  }
  // A browser id counts only when that browser's visit is on record; an id the page made up is not a link.
  const visitorId = known ? vid : null;
  if (known && hasTags(known)) return { visitorId, ...known };
  const sent = tagsFromBody(body);
  if (hasTags(sent)) return { visitorId, ...sent };
  return { visitorId, ...tagsFromQuery(refererQuery(req)) };
}

const hasAttribution = (a: SignUpAttribution): boolean => a.visitorId !== null || hasTags(a);

/**
 * A learner's first touch, from their earliest attributed opt-in for one of the five, written once (a later call finds
 * the row and changes nothing), and every browser their opt-ins came from linked to them, so a test account's visits
 * leave every count. Returns whether a first touch was written.
 */
export async function recordUserFirstTouch(db: Database, userId: string, now: number): Promise<boolean> {
  const [user] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user) return false;
  const email = user.email.trim().toLowerCase();
  const optIns = await db
    .select({
      id: ai101Waitlist.id,
      source: ai101Waitlist.source,
      src: ai101Waitlist.src,
      visitorId: ai101Waitlist.visitorId,
      utmSource: ai101Waitlist.utmSource,
      utmMedium: ai101Waitlist.utmMedium,
      utmCampaign: ai101Waitlist.utmCampaign,
      utmContent: ai101Waitlist.utmContent,
    })
    .from(ai101Waitlist)
    .where(and(eq(ai101Waitlist.email, email), inArray(ai101Waitlist.source, [...LEAD_MAGNET_PAGES])))
    .orderBy(asc(ai101Waitlist.createdAt), asc(ai101Waitlist.id));
  const vids = [...new Set(optIns.map((o) => o.visitorId).filter((v): v is string => v !== null))];
  if (vids.length > 0) {
    await db
      .update(leadVisitors)
      .set({ userId, linkedAt: now })
      .where(and(inArray(leadVisitors.id, vids), or(isNull(leadVisitors.userId), eq(leadVisitors.userId, userId)), isNull(leadVisitors.linkedAt)));
  }
  const first = optIns.find((o) => hasAttribution(o));
  if (!first) return false;
  const [visitor] = first.visitorId
    ? await db.select({ firstSeenAt: leadVisitors.firstSeenAt }).from(leadVisitors).where(eq(leadVisitors.id, first.visitorId)).limit(1)
    : [];
  const written = await db
    .insert(userFirstTouch)
    .values({
      userId,
      visitorId: first.visitorId,
      signupId: first.id,
      page: first.source,
      utmSource: first.utmSource,
      utmMedium: first.utmMedium,
      utmCampaign: first.utmCampaign,
      utmContent: first.utmContent,
      src: first.src,
      firstSeenAt: visitor?.firstSeenAt ?? null,
      recordedAt: now,
    })
    .onConflictDoNothing({ target: userFirstTouch.userId })
    .returning({ userId: userFirstTouch.userId });
  return written.length > 0;
}

/** After an opt-in: when its address is already a learner's, that learner's first touch and browsers. Never throws. */
export async function linkSignUp(db: Database, email: string, now: number): Promise<void> {
  try {
    const [user] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
    if (user) await recordUserFirstTouch(db, user.id, now);
  } catch {
    // Attribution never costs an opt-in.
  }
}

/** At a sign-in (auth/sessions.ts): the learner's first touch, if an opt-in has one and none is on record. Never throws. */
export async function firstTouchAtSignIn(db: Database, userId: string, now: number): Promise<void> {
  try {
    const [done] = await db.select({ userId: userFirstTouch.userId }).from(userFirstTouch).where(eq(userFirstTouch.userId, userId)).limit(1);
    if (!done) await recordUserFirstTouch(db, userId, now);
  } catch {
    // Attribution never costs a sign-in.
  }
}

/** `POST /api/lead-magnets/visit`. Registered with the opt-ins (app.ts), whenever a database is configured. */
export function registerLeadMagnetVisits(app: FastifyInstance): void {
  app.post(
    LEAD_MAGNET_PATHS.visit,
    { bodyLimit: VISIT_BODY_LIMIT, preHandler: requireJsonSameOrigin, config: { rateLimit: { max: VISIT_RATE_MAX, timeWindow: VISIT_RATE_WINDOW } } },
    async (req, reply): Promise<FastifyReply> => {
      const parsed = visitBody.safeParse(req.body ?? {});
      const body = parsed.success ? parsed.data : null;
      if (!body || !isVisitorId(body.vid) || !isLeadMagnetPage(body.page)) {
        return reply.code(400).send({ error: 'Expected a JSON body of { vid, page, utmSource?, utmMedium?, utmCampaign?, utmContent?, src?, ref? }.' });
      }
      const ref = referrerHost(body.ref);
      try {
        const { recorded } = await recordVisit(
          getDb(),
          { vid: body.vid, page: body.page, tags: tagsFromBody(body), src: cleanTag(body.src, SRC_MAX), referrer: ref === ownHost(req) ? null : ref },
          clock.now(),
        );
        req.log.info({ page: body.page, recorded }, 'lead magnet visit');
      } catch (err: unknown) {
        // The driver's message carries the bound values; the code is enough.
        const cause = (err as { cause?: { code?: unknown } }).cause;
        const code = (err as { code?: unknown }).code ?? cause?.code;
        req.log.error({ code: typeof code === 'string' ? code : undefined }, 'lead magnet visit: insert failed');
      }
      return reply.code(204).send();
    },
  );
}
