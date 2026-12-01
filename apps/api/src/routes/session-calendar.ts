// GET /api/sessions/calendar — the Zoom join URL stored on each course session, for a learner's
// calendar invites. `GET /api/course` still withholds it. This route is the calendar's copy of the
// same rows: Google, Outlook and a single-event .ics put the URL in location and the description,
// next to the session's week page. An empty string is an empty location. Nothing here invents a URL.
//
// A learner sees it only when the course is open for them (including the pre-launch preview), and
// only their own cohort. Staff read a cohort the same way the course route does.

import { courseSessions } from '@ai/core/course';
import { DEFAULT_COHORT_ID } from '@ai/core/accelerator';
import type { Db } from '@ai/core';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { requireSession, viewerOrThrow } from '../auth';
import { getDb } from '../db/client';
import { loadDb } from '../db/io';
import { clock } from '../lib/clock';
import { courseEntryFor, viewerCohortId } from '../lib/course-access';

export function sessionZooms(db: Db, cohortId: string): { id: string; zoom: string }[] {
  const ids = new Set(courseSessions(db, cohortId).map((s) => s.id));
  return db.sessions
    .filter((s) => s.cohortId === cohortId && ids.has(s.id))
    .map((s) => ({ id: s.id, zoom: s.zoom.trim() }));
}

export function registerSessionCalendarRoute(app: FastifyInstance): void {
  app.get<{ Querystring: { cohort?: string } }>(
    '/api/sessions/calendar',
    { preHandler: requireSession },
    async (req, reply): Promise<FastifyReply> => {
      const { actor } = viewerOrThrow(req);
      const loaded = await loadDb(getDb());
      let cohortId = DEFAULT_COHORT_ID;
      if (actor.kind === 'learner') {
        const me = loaded.users.find((u) => u.id === actor.userId);
        const entry = me && me.status === 'active' ? await courseEntryFor(getDb(), actor.userId, clock.now()) : null;
        const mine = me ? await viewerCohortId(getDb(), actor.userId) : null;
        if (!entry?.open || !mine) return reply.code(404).send({ error: 'No sessions' });
        cohortId = mine;
      } else if (actor.kind === 'staff') {
        const asked = typeof req.query.cohort === 'string' && req.query.cohort ? req.query.cohort : null;
        cohortId = asked ?? DEFAULT_COHORT_ID;
      } else {
        return reply.code(404).send({ error: 'No sessions' });
      }
      reply.header('cache-control', 'no-store');
      return reply.code(200).send({ sessions: sessionZooms(loaded, cohortId) });
    },
  );
}
