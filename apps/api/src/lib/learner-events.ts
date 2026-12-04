// Learner Insights (D-279, spec §§ 6, 7, 8, 9.2): the writers for `learner_events` and `learner_time` (migration 0053).
//
// The same rules as `recordUsage` (`lib/usage.ts`): learners only (the statement joins `users` on `kind = 'learner'`, so
// staff write nothing), SKIPPED DURING A MASQUERADE (`req.masquerade`), and fire-and-forget through `observe`: a failure
// is logged and swallowed, so analytics never breaks a download, a join or a page. The server stamps `at`, `day`, the
// bucket, `team_id` and `cohort_id`; nothing a browser says about time is trusted.
//
// `team_id` and `cohort_id` are copied at write time, so a later team move does not rewrite history. The cohort is the
// one `viewerCohortId` (the files route's), kept here for five minutes per learner so a pulse a minute costs no extra
// reads (spec § 10: at most three statements per write).

import type { FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import { PULSE_LIMITS, timeBucketOf, minuteAllowance, programDay, validateEvent } from '@ai/core';
import type { LearnerEvent, PulseTime } from '@ai/core';
import { getDb } from '../db/client';
import { viewerCohortId } from './course-access';
import { clock } from './clock';
import { observe } from './observe';

const CONTEXT_TTL_MS = 5 * 60_000;
const contexts = new Map<string, { cohortId: string; at: number }>();

/** The learner's cohort as `viewerCohortId` says, cached for five minutes in this process. */
async function cohortOf(userId: string, now: number): Promise<string> {
  const hit = contexts.get(userId);
  if (hit && now - hit.at < CONTEXT_TTL_MS) return hit.cohortId;
  const cohortId = await viewerCohortId(getDb(), userId);
  if (contexts.size > 5_000) contexts.clear();
  contexts.set(userId, { cohortId, at: now });
  return cohortId;
}

/** Tests only: forget the cached cohorts and the per-minute seconds. */
export function resetLearnerEventCaches(): void {
  contexts.clear();
  minutes.clear();
}

/** One server-side event for `userId` (spec § 6), unless this request is a masquerade's. An invalid event is dropped. */
export function recordLearnerEvent(req: FastifyRequest, userId: string, event: LearnerEvent): void {
  recordLearnerEvents(req, userId, [event]);
}

/** Several events in one insert. Each is checked against core's closed list; what fails is dropped and logged. */
export function recordLearnerEvents(req: FastifyRequest, userId: string, events: readonly LearnerEvent[]): void {
  if (req.masquerade) return;
  const ok = events.map(validateEvent).filter((e): e is LearnerEvent => e !== null);
  if (ok.length < events.length) req.log.info({ dropped: events.length - ok.length }, 'learner events dropped');
  if (!ok.length) return;
  const now = clock.now();
  const day = programDay(now);
  observe('learner-events', async () => {
    const cohortId = await cohortOf(userId, now);
    const rows = sql.join(
      ok.map((e) => sql`(${e.name}, ${e.moduleId ?? null}, ${e.stepId ?? null}, ${e.target ?? null}, ${e.route ?? null}, ${e.data ? JSON.stringify(e.data) : null}::jsonb)`),
      sql`, `,
    );
    await getDb().execute(sql`
      insert into learner_events (at, day, user_id, team_id, cohort_id, name, module_id, step_id, target, route, data)
      select ${now}, ${day}, u.id, u.team_id, ${cohortId}, v.name, v.module_id, v.step_id, v.target, v.route, v.data
      from users u, (values ${rows}) as v(name, module_id, step_id, target, route, data)
      where u.id = ${userId} and u.kind = 'learner'
    `);
  });
}

// Spec § 7: a learner's accepted seconds per rolling real minute, in this process. Losing it on a restart is fine.
const minutes = new Map<string, [number, number][]>();

/**
 * Trims `items` to what this learner may still add this minute (150 seconds per rolling minute), in order. Pure but for
 * the per-process map it reads and writes.
 */
export function allowSeconds(userId: string, items: readonly PulseTime[], now: number): PulseTime[] {
  const recent = (minutes.get(userId) ?? []).filter(([at]) => now - at < 60_000);
  let left = minuteAllowance(recent, now);
  const out: PulseTime[] = [];
  for (const t of items) {
    if (left <= 0) break;
    const sec = Math.min(t.sec, left);
    out.push({ ...t, sec, watching: Math.min(t.watching, sec) });
    left -= sec;
  }
  const used = out.reduce((n, t) => n + t.sec, 0);
  if (used) recent.push([now, used]);
  if (minutes.size > 5_000) minutes.clear();
  minutes.set(userId, recent);
  return out;
}

/**
 * Active seconds for `userId` in the server's current five-minute bucket (spec § 7), upserted on the primary key with
 * the bucket capped at 300 seconds and watching at the seconds. Skipped during a masquerade.
 */
export function recordLearnerTime(req: FastifyRequest, userId: string, items: readonly PulseTime[]): void {
  if (req.masquerade || !items.length) return;
  const now = clock.now();
  const allowed = allowSeconds(userId, items, now);
  if (!allowed.length) return;
  // One row per key: two items for the same step in one pulse add up before the upsert (Postgres refuses to touch a
  // row twice in one statement).
  const byKey = new Map<string, PulseTime>();
  for (const t of allowed) {
    const k = `${t.moduleId}\u0000${t.stepId}\u0000${t.surface}`;
    const prev = byKey.get(k);
    byKey.set(k, prev ? { ...prev, sec: prev.sec + t.sec, watching: prev.watching + t.watching } : t);
  }
  const bucket = timeBucketOf(now);
  const cap = PULSE_LIMITS.bucketSeconds;
  observe('learner-time', async () => {
    const cohortId = await cohortOf(userId, now);
    const rows = sql.join(
      [...byKey.values()].map((t) => sql`(${t.moduleId}, ${t.stepId}, ${t.surface}, ${Math.min(cap, t.sec)}::int, ${Math.min(cap, t.watching, t.sec)}::int)`),
      sql`, `,
    );
    await getDb().execute(sql`
      insert into learner_time (user_id, bucket, module_id, step_id, surface, team_id, cohort_id, seconds, watching)
      select u.id, ${bucket}, v.module_id, v.step_id, v.surface, u.team_id, ${cohortId}, v.seconds, v.watching
      from users u, (values ${rows}) as v(module_id, step_id, surface, seconds, watching)
      where u.id = ${userId} and u.kind = 'learner'
      on conflict on constraint learner_time_pk do update set
        seconds = least(${cap}, learner_time.seconds + excluded.seconds),
        watching = least(least(${cap}, learner_time.seconds + excluded.seconds), learner_time.watching + excluded.watching)
    `);
  });
}
