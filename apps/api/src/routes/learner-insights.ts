// Learner Insights (D-279, spec §§ 5.3, 5.4, 7, 9.1): the two learner write routes.
//
//   POST /api/learn/pulse  204 always for a request that passes the guards. Active time (`learner_time`) and the
//                          browser's events (`learner_events`, `CLIENT_EVENT_NAMES` only), checked by core's
//                          `validatePulse`; what fails is dropped and logged, never an error.
//   POST /api/learn/watch  200 `{ pct, completed }`. Unions this visit's watched spans into `video_watch`, so watching
//                          adds up across visits. A new visit counts one `lesson_play` (`usage_daily`) and one
//                          `video_play` event; the first time the union reaches 90 percent writes `video_complete`.
//
// Both: signed in, JSON from this origin, 16 KB at most, rate limited per session (6 and 12 a minute). Learners only:
// staff get 204 from pulse and 403 from watch, and write nothing. During a masquerade both answer 204 and write nothing
// (and `masqueradeWriteBlock` lets them through only with the MASQUERADE_QUIET_WRITES change; without it the block
// answers first). `audit_log` is never written here.

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import { VIDEO_FINISHED, capSpans, mayRecordVideo, spansSeconds, unionSpans, validatePulse, watchedPct } from '@ai/core';
import type { LearnerEvent, SpanPair } from '@ai/core';
import { requireJsonSameOrigin, requireSession, viewerOrThrow } from '../auth';
import { getDb } from '../db/client';
import { loadDb } from '../db/io';
import { clock } from '../lib/clock';
import { viewerAccessFor } from '../lib/course-access';
import { recordLearnerEvents, recordLearnerTime } from '../lib/learner-events';
import { observe } from '../lib/observe';
import { recordUsage } from '../lib/usage';

export const LEARN_PULSE_PATH = '/api/learn/pulse';
export const LEARN_WATCH_PATH = '/api/learn/watch';

const BODY_LIMIT = 16 * 1024;
/** Spans a single watch post may carry; the stored record keeps at most `MAX_SPANS` after the union. */
const MAX_POSTED_SPANS = 200;
/** A posted duration this far from the stored one means the video was replaced: its spans start over. */
const DURATION_DRIFT_S = 2;
const ACCESS_TTL_MS = 5 * 60_000;

// Which module ids exist, for `validatePulse`, read at most every five minutes.
let known: { ids: Set<string>; at: number } | null = null;
async function knownModules(now: number): Promise<Set<string>> {
  if (known && now - known.at < ACCESS_TTL_MS) return known.ids;
  const rows = (await getDb().execute(sql`select id from modules`)) as unknown as { id: string }[];
  known = { ids: new Set(rows.map((r) => r.id)), at: now };
  return known.ids;
}

// Whether a learner may record watching a module: `mayRecordVideo` (saveVideoProgress' own checks), kept five minutes,
// so a video playing does not load the whole Db every ten seconds.
const access = new Map<string, { ok: boolean; at: number }>();
async function mayWatch(userId: string, moduleId: string, now: number): Promise<boolean> {
  const k = `${userId}\u0000${moduleId}`;
  const hit = access.get(k);
  if (hit && now - hit.at < ACCESS_TTL_MS) return hit.ok;
  const [db, a] = await Promise.all([loadDb(getDb()), viewerAccessFor(getDb(), userId, now)]);
  const ok = mayRecordVideo(db, { kind: 'learner', userId }, moduleId, { now, course: a.accelerator, ...(a.early ? { early: true } : {}) });
  if (access.size > 5_000) access.clear();
  access.set(k, { ok, at: now });
  return ok;
}

/** Tests only. */
export function resetLearnerInsightCaches(): void {
  known = null;
  access.clear();
}

const learnerIdOf = (req: FastifyRequest): string | null => {
  const { actor } = viewerOrThrow(req);
  return actor.kind === 'learner' ? actor.userId : null;
};

interface WatchBody {
  moduleId: string;
  videoId: string;
  durationS: number;
  spans: SpanPair[];
  visit: string;
}

/** The watch body, checked by hand: ids within the columns, a duration of a second to a day, whole-second spans. */
function parseWatch(body: unknown): WatchBody | null {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const id = (v: unknown, max: number) => typeof v === 'string' && v.trim() !== '' && v.length <= max;
  if (!id(b.moduleId, 80) || !id(b.videoId, 300) || !id(b.visit, 64)) return null;
  const durationS = typeof b.durationS === 'number' && Number.isFinite(b.durationS) ? Math.round(b.durationS) : NaN;
  if (!(durationS >= 1 && durationS <= 86_400)) return null;
  if (!Array.isArray(b.spans) || b.spans.length > MAX_POSTED_SPANS) return null;
  const spans: SpanPair[] = [];
  for (const p of b.spans) {
    if (!Array.isArray(p) || p.length !== 2 || typeof p[0] !== 'number' || typeof p[1] !== 'number' || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null;
    const start = Math.max(0, Math.floor(p[0]));
    const end = Math.min(durationS, Math.ceil(p[1]));
    if (end > start) spans.push([start, end]);
  }
  return { moduleId: b.moduleId as string, videoId: b.videoId as string, durationS, spans, visit: b.visit as string };
}

interface WatchRow {
  spans: [number, number][];
  duration_s: number;
  visits: number;
  last_visit: string | null;
  completed_at: string | number | null;
}

export function registerLearnerInsightRoutes(app: FastifyInstance): void {
  app.post(
    LEARN_PULSE_PATH,
    { bodyLimit: BODY_LIMIT, preHandler: [requireSession, requireJsonSameOrigin], config: { rateLimit: { max: 6, timeWindow: '1 minute' } } },
    async (req, reply): Promise<FastifyReply> => {
      // A masquerade, staff and anyone not a learner: answered as a success, nothing written (spec § 8).
      const userId = learnerIdOf(req);
      if (req.masquerade || !userId) return reply.code(204).send();
      const now = clock.now();
      const ids = await knownModules(now);
      const v = validatePulse(req.body, { knownModule: (m) => ids.has(m) });
      if (v.dropped) req.log.info({ dropped: v.dropped }, 'learner pulse items dropped');
      recordLearnerTime(req, userId, v.time);
      recordLearnerEvents(req, userId, v.events);
      return reply.code(204).send();
    },
  );

  app.post(
    LEARN_WATCH_PATH,
    { bodyLimit: BODY_LIMIT, preHandler: [requireSession, requireJsonSameOrigin], config: { rateLimit: { max: 12, timeWindow: '1 minute' } } },
    async (req, reply): Promise<FastifyReply> => {
      if (req.masquerade) return reply.code(204).send();
      const userId = learnerIdOf(req);
      if (!userId) return reply.code(403).send({ error: 'That action is for learners.' });
      const body = parseWatch(req.body);
      if (!body) return reply.code(400).send({ error: 'That is not a watched part of a video.' });
      const now = clock.now();
      if (!(await mayWatch(userId, body.moduleId, now))) return reply.code(403).send({ error: 'That video is not open to you.' });

      // One transaction, the row locked: two tabs posting at once union into one record, and a retried post changes
      // nothing (the union is idempotent).
      const out = await getDb().transaction(async (tx) => {
        const [row] = (await tx.execute(sql`
          select spans, duration_s, visits, last_visit, completed_at from video_watch
          where user_id = ${userId} and module_id = ${body.moduleId} and video_id = ${body.videoId}
          for update
        `)) as unknown as WatchRow[];
        const replaced = row !== undefined && Math.abs(row.duration_s - body.durationS) > DURATION_DRIFT_S;
        const before: SpanPair[] = row && !replaced ? row.spans : [];
        const spans = capSpans(unionSpans(before, body.spans)).map(([s, e]) => [s, Math.min(e, body.durationS)] as [number, number]);
        const watchedS = Math.min(body.durationS, spansSeconds(spans));
        const newVisit = !row || row.last_visit !== body.visit;
        const wasDone = row?.completed_at != null && !replaced;
        const done = wasDone || watchedS / body.durationS >= VIDEO_FINISHED;
        const completedAt = wasDone ? Number(row!.completed_at) : done ? now : null;
        await tx.execute(sql`
          insert into video_watch (user_id, module_id, video_id, spans, duration_s, watched_s, visits, last_visit, first_at, last_at, completed_at)
          values (${userId}, ${body.moduleId}, ${body.videoId}, ${JSON.stringify(spans)}::jsonb, ${body.durationS}, ${watchedS}, 1, ${body.visit}, ${now}, ${now}, ${completedAt})
          on conflict on constraint video_watch_pk do update set
            spans = excluded.spans, duration_s = excluded.duration_s, watched_s = excluded.watched_s,
            visits = video_watch.visits + ${newVisit && row ? 1 : 0}, last_visit = excluded.last_visit,
            last_at = excluded.last_at, completed_at = excluded.completed_at
        `);
        return { pct: watchedPct(spans, body.durationS), completed: done, newVisit, justDone: done && !wasDone, watchedS };
      });

      // After the commit, fire and forget: what the visit counts. None of it changes the answer. A new visit's play is
      // written before its completion, in one insert, after the path is read (`learner_prefs`).
      if (out.newVisit) recordUsage(req, userId, 'lesson_play');
      if (out.newVisit || out.justDone) {
        const done: LearnerEvent | null = out.justDone ? { name: 'video_complete', moduleId: body.moduleId, target: body.videoId, data: { watchedS: out.watchedS, durationS: body.durationS } } : null;
        observe('learner-events', async () => {
          let play: LearnerEvent | null = null;
          if (out.newVisit) {
            const [pref] = (await getDb().execute(sql`select value from learner_prefs where user_id = ${userId} and key = 'path'`)) as unknown as { value: string }[];
            const path = pref?.value === 'claude' || pref?.value === 'chatgpt' ? pref.value : null;
            play = { name: 'video_play', moduleId: body.moduleId, target: body.videoId, data: path ? { path } : null };
          }
          recordLearnerEvents(req, userId, [play, done].filter((e): e is LearnerEvent => e !== null));
        });
      }
      return reply.code(200).send({ pct: out.pct, completed: out.completed });
    },
  );
}
