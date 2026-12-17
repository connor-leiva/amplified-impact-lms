// GET /j/:code — the short join link a reminder text carries.
//
// Public on purpose. A tap should open Zoom, not a sign-in screen. The link does not check cohort
// membership: anyone who has it can join while Join is open, including someone a learner forwarded
// it to. A per-recipient `?t=` token attributes the tap to the person the text was sent to, even
// when a different person is signed in on that phone. A missing or bad token falls through to the
// signed-in learner, and then to anonymous. The redirect still happens.
//
// `?c=1` is the holding page coming back when Join opens. That continuation is not a second tap.
//
// Clicks go to `session_join_clicks`, not `audit_log`. The audit log's actor is staff or the
// system, and these rows are what the click count queries.

import { sql } from 'drizzle-orm';
import { canScheduleSmsReminder, isJoinCode, joinLinkDecision, sessionJoinCode } from '@ai/core';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireSession, viewerOrThrow } from '../auth';
import { SESSION_COOKIE, readSession } from '../auth/sessions';
import { userById } from '../auth/viewer';
import { staffActor } from '../console/guard';
import { getDb } from '../db/client';
import { sessionJoinClicks, sessions } from '../db/schema';
import { joinHoldingHtml, joinMissingHtml } from '../join/page';
import { verifyJoinToken } from '../join/token';
import { clock } from '../lib/clock';

export const JOIN_LINK_PATH = '/j/:code';
export const JOIN_CLICKS_PATH = '/api/admin/cohorts/:cohortId/join-clicks';

const COUNTS_FORBIDDEN = 'Only an Owner or an Admin can see join clicks.';

type Via = 'session' | 'token' | 'anonymous';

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

function queryValue(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

async function cookieUser(req: FastifyRequest): Promise<{ id: string; kind: string } | null> {
  const raw = req.cookies[SESSION_COOKIE];
  if (!raw) return null;
  const unsigned = req.unsignCookie(raw);
  if (!unsigned.valid || !unsigned.value) return null;
  const row = await readSession(getDb(), unsigned.value, clock.now());
  if (!row) return null;
  const user = await userById(getDb(), row.userId);
  if (!user) return null;
  return { id: user.id, kind: user.kind };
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
  if (matches.length !== 1) return null;
  const row = matches[0]!;
  return {
    ...row,
    replay: row.replay,
    replayUrl: row.replayUrl,
  };
}

async function attribute(req: FastifyRequest, code: string, token: string): Promise<{ userId: string | null; via: Via }> {
  if (token) {
    const named = verifyJoinToken(code, token);
    if (named) {
      const user = await userById(getDb(), named);
      if (user) return { userId: user.id, via: 'token' };
    }
  }
  const cookie = await cookieUser(req);
  if (cookie) return { userId: cookie.id, via: 'session' };
  return { userId: null, via: 'anonymous' };
}

function sendHtml(reply: FastifyReply, status: number, html: string): FastifyReply {
  return reply
    .code(status)
    .header('cache-control', 'no-store')
    .header('referrer-policy', 'no-referrer')
    .header('x-robots-tag', 'noindex')
    .type('text/html; charset=utf-8')
    .send(html);
}

function sendRedirect(reply: FastifyReply, url: string): FastifyReply {
  return reply.code(302).header('cache-control', 'no-store').header('referrer-policy', 'no-referrer').redirect(url);
}

export function registerSessionJoinRoutes(app: FastifyInstance): void {
  app.get<{ Params: { code: string }; Querystring: { t?: string; c?: string } }>(JOIN_LINK_PATH, async (req, reply) => {
    const code = req.params.code.toLowerCase();
    if (!isJoinCode(code)) return sendHtml(reply, 404, joinMissingHtml());
    const session = await findSession(code);
    if (!session) return sendHtml(reply, 404, joinMissingHtml());

    const now = clock.now();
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
    const token = queryValue(req.query.t);
    const continuation = queryValue(req.query.c) === '1';
    if (req.method === 'GET' && !continuation) {
      try {
        const who = await attribute(req, code, token);
        await getDb().insert(sessionJoinClicks).values({
          at: now,
          sessionId: session.id,
          cohortId: session.cohortId,
          userId: who.userId,
          via: who.via,
        });
      } catch (err) {
        req.log.error({ reason: err instanceof Error ? err.name : 'error' }, 'Join click was not recorded');
      }
    }

    if (decision.kind === 'zoom' || decision.kind === 'replay') return sendRedirect(reply, decision.url);
    if (decision.kind === 'sessions') return sendRedirect(reply, '/sessions');
    const next = `/j/${code}?c=1`;
    return sendHtml(reply, 200, joinHoldingHtml({ title: session.title, start: session.start, opensAt: decision.opensAt, now, continuePath: next }));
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
