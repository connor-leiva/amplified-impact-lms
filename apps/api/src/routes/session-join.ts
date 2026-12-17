// GET /j/:code — the short join link in a reminder text.
//
// A tap does not open Zoom until the person is signed in and allowed in. Allowed means they are on
// the session's cohort roster, or they are Owner or Admin staff. Anyone else never receives the
// Zoom URL, in a redirect or in a page.
//
//   not signed in              302 to /sign-in?next=/j/<code>  (same-origin, one code, safeNext)
//   signed in, not allowed     the learner shell's "for cohort learners" page
//   signed in, allowed, early  the learner shell's holding page, which comes back when Join opens
//   signed in, allowed, open   302 to the session's https Zoom URL
//   signed in, allowed, ended  302 to the replay, or to /sessions
//
// GET /api/join-link/:code is what those two pages read. It names the session and the state. It
// never includes a Zoom URL or a replay URL. The document route above is the only redirect to Zoom.
//
// Clicks are one row per signed-in tap (`session_join_clicks`). `?c=1` is the holding page coming
// back, not a second tap. There is no anonymous path to Zoom, and no token that grants access.

import { sql } from 'drizzle-orm';
import { canScheduleSmsReminder, isJoinCode, joinLinkDecision, sessionJoinCode } from '@ai/core';
import type { CohortRoster } from '@ai/core';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireSession, viewerOrThrow } from '../auth';
import { SESSION_COOKIE, readSession } from '../auth/sessions';
import { userById } from '../auth/viewer';
import type { UserRow } from '../auth/viewer';
import { staffActor } from '../console/guard';
import { getDb } from '../db/client';
import { sessionJoinClicks, sessions } from '../db/schema';
import { cohortRoster } from '../lib/cohort-roster';
import { clock } from '../lib/clock';

export const JOIN_LINK_PATH = '/j/:code';
export const JOIN_LINK_API_PATH = '/api/join-link/:code';
export const JOIN_CLICKS_PATH = '/api/admin/cohorts/:cohortId/join-clicks';

const COUNTS_FORBIDDEN = 'Only an Owner or an Admin can see join clicks.';

interface SessionRow {
  id: string;
  cohortId: string;
  title: string;
  start: number;
  mins: number;
  zoom: string;
  live: boolean;
  replay: string | null;
  replayUrl: string | null;
}

export type JoinLinkBody =
  | { state: 'wait'; title: string; start: number; opensAt: number }
  | { state: 'denied'; title: string }
  | { state: 'missing' }
  | { state: 'go' };

function allowed(user: UserRow, roster: CohortRoster, cohortId: string): boolean {
  if (user.kind === 'staff' && canScheduleSmsReminder(user.staffRole)) return true;
  return roster[cohortId]?.learners.includes(user.id) ?? false;
}

async function signedIn(req: FastifyRequest): Promise<UserRow | null> {
  const raw = req.cookies[SESSION_COOKIE];
  if (!raw) return null;
  const unsigned = req.unsignCookie(raw);
  if (!unsigned.valid || !unsigned.value) return null;
  const row = await readSession(getDb(), unsigned.value, clock.now());
  if (!row) return null;
  return userById(getDb(), row.userId);
}

async function findSession(code: string): Promise<SessionRow | null> {
  const rows = await getDb()
    .select({
      id: sessions.id,
      cohortId: sessions.cohortId,
      title: sessions.title,
      start: sessions.start,
      mins: sessions.mins,
      zoom: sessions.zoom,
      live: sessions.live,
      replay: sessions.replay,
      replayUrl: sessions.replayUrl,
    })
    .from(sessions);
  const matches = rows.filter((row) => sessionJoinCode(row.id) === code);
  return matches.length === 1 ? matches[0]! : null;
}

function signInTo(code: string): string {
  return `/sign-in?next=${encodeURIComponent(`/j/${code}`)}`;
}

/** The shell page. No Zoom URL is written. Tests have no built SPA, so they get an empty 204. */
async function showShell(reply: FastifyReply, state: 'wait' | 'denied' | 'missing'): Promise<FastifyReply> {
  reply.header('cache-control', 'no-store');
  reply.header('referrer-policy', 'no-referrer');
  reply.header('x-join-page', state);
  const sendFile = (reply as FastifyReply & { sendFile?: (path: string) => FastifyReply }).sendFile;
  if (typeof sendFile === 'function') {
    try {
      return await sendFile.call(reply, 'index.html');
    } catch {
      /* no built file in a test */
    }
  }
  return reply.code(204).send();
}

function redirect(reply: FastifyReply, url: string): FastifyReply {
  return reply.code(302).header('cache-control', 'no-store').header('referrer-policy', 'no-referrer').redirect(url);
}

async function logClick(req: FastifyRequest, session: SessionRow, userId: string, now: number): Promise<void> {
  if (req.method !== 'GET') return;
  const cont = (req.query as { c?: unknown }).c;
  if (cont === '1') return;
  try {
    await getDb().insert(sessionJoinClicks).values({
      at: now,
      sessionId: session.id,
      cohortId: session.cohortId,
      userId,
      via: 'session',
    });
  } catch (err) {
    req.log.error({ reason: err instanceof Error ? err.name : 'error' }, 'Join click was not recorded');
  }
}

/** What the shell may show. Never a URL. */
export async function joinLinkBody(code: string, user: UserRow, now: number): Promise<JoinLinkBody> {
  if (!isJoinCode(code)) return { state: 'missing' };
  const session = await findSession(code);
  if (!session) return { state: 'missing' };
  const roster = await cohortRoster(getDb());
  if (!allowed(user, roster, session.cohortId)) return { state: 'denied', title: session.title };
  const decision = joinLinkDecision(
    {
      title: session.title,
      start: session.start,
      mins: session.mins,
      zoom: session.zoom,
      live: session.live,
      replay: session.replay as 'processing' | 'ready' | null,
      replayUrl: session.replayUrl ?? undefined,
    },
    now,
  );
  if (decision.kind === 'wait') return { state: 'wait', title: session.title, start: session.start, opensAt: decision.opensAt };
  return { state: 'go' };
}

export function registerSessionJoinRoutes(app: FastifyInstance): void {
  app.get<{ Params: { code: string }; Querystring: { c?: string } }>(JOIN_LINK_PATH, async (req, reply) => {
    const code = req.params.code.toLowerCase();
    const user = await signedIn(req);
    if (!user) {
      if (!isJoinCode(code)) return redirect(reply, '/sign-in');
      return redirect(reply, signInTo(code));
    }
    if (!isJoinCode(code)) return showShell(reply, 'missing');
    const session = await findSession(code);
    if (!session) return showShell(reply, 'missing');
    const now = clock.now();
    const roster = await cohortRoster(getDb());
    if (!allowed(user, roster, session.cohortId)) {
      await logClick(req, session, user.id, now);
      return showShell(reply, 'denied');
    }
    const decision = joinLinkDecision(
      {
        title: session.title,
        start: session.start,
        mins: session.mins,
        zoom: session.zoom,
        live: session.live,
        replay: session.replay as 'processing' | 'ready' | null,
        replayUrl: session.replayUrl ?? undefined,
      },
      now,
    );
    await logClick(req, session, user.id, now);
    if (decision.kind === 'zoom') return redirect(reply, decision.url);
    if (decision.kind === 'replay') return redirect(reply, decision.url);
    if (decision.kind === 'sessions') return redirect(reply, '/sessions');
    return showShell(reply, 'wait');
  });

  app.get<{ Params: { code: string } }>(JOIN_LINK_API_PATH, { preHandler: requireSession }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const { actor } = viewerOrThrow(req);
    const user = await userById(getDb(), actor.kind === 'staff' ? actor.staffId : actor.userId);
    if (!user) return reply.code(401).send({ error: 'Not signed in' });
    const body = await joinLinkBody(req.params.code.toLowerCase(), user, clock.now());
    return reply.code(200).send(body);
  });

  app.get<{ Params: { cohortId: string } }>(JOIN_CLICKS_PATH, { preHandler: requireSession }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const actor = staffActor(viewerOrThrow(req));
    if (!actor || !canScheduleSmsReminder(actor.role)) return reply.code(403).send({ error: COUNTS_FORBIDDEN });
    const rows = (await getDb().execute(sql`
      select c.session_id as "sessionId",
             count(*)::int as total,
             count(distinct c.user_id) filter (where u.kind = 'learner')::int as learners
      from session_join_clicks c
      left join users u on u.id = c.user_id
      where c.cohort_id = ${req.params.cohortId}
      group by c.session_id
      order by c.session_id
    `)) as unknown as { sessionId: string; total: number; learners: number }[];
    return reply.code(200).send({
      counts: rows.map((row) => ({ sessionId: row.sessionId, total: Number(row.total), learners: Number(row.learners) })),
    });
  });
}
