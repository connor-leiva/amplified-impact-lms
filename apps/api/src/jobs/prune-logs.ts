// Retention for the email log and usage counts (D-166, D6): email rows older than 180 days and usage
// days older than 400 are deleted, once per scheduler tick, in its own try/catch (`scheduler.ts`), so
// it can never cost a reminder its tick. Both deletes are bounded by an index (`email_log_at_idx`, the
// usage table's primary key, which starts with the day). The audit log is never pruned (D6).
// D-263: Resend's webhook events go with the email log, by when they arrived (`resend_events_received_idx`):
// an event arrives after its send, so a row past 180 days has no event that isn't too.
// D-279 (Learner Insights, spec § 10): `learner_events` by day, `learner_time` by bucket and `video_watch` by its last
// watch, all after the same 400 days as usage. Each delete is bounded by an index (`learner_events_day`, the time
// table's cohort-bucket index scan, and the watch table's scan of its own small rows). `audit_log` is never touched.
// The go-live is kept: the first learner event and the first active-time bucket are never pruned, so "Tracking started"
// stays the day tracking first recorded data in production and never moves forward with retention (D-279).

import { and, lt, sql } from 'drizzle-orm';
import { DAY_MS, EMAIL_LOG_RETENTION_DAYS, USAGE_RETENTION_DAYS, addDays, programDay } from '@ai/core';
import type { Database } from '../db/client';
import { emailLog, learnerEvents, learnerTime, resendEvents, usageDaily, videoWatch } from '../db/schema';

/** Deletes what is past retention at `now`; how many rows of each went. */
export async function pruneEmailAndUsage(
  db: Pick<Database, 'transaction'>,
  now: number,
): Promise<{ emails: number; usage: number; events: number; insights: { events: number; time: number; watch: number } }> {
  return db.transaction(async (tx) => {
    const cutoff = now - EMAIL_LOG_RETENTION_DAYS * DAY_MS;
    const emails = await tx.delete(emailLog).where(lt(emailLog.at, cutoff)).returning({ id: emailLog.id });
    const events = await tx.delete(resendEvents).where(lt(resendEvents.receivedAt, cutoff)).returning({ id: resendEvents.id });
    const firstKept = addDays(programDay(now), -USAGE_RETENTION_DAYS);
    const usage = await tx.delete(usageDaily).where(lt(usageDaily.day, firstKept)).returning({ day: usageDaily.day });
    const insightCutoff = now - USAGE_RETENTION_DAYS * DAY_MS;
    const le = await tx.delete(learnerEvents).where(and(lt(learnerEvents.day, firstKept), sql`${learnerEvents.id} <> (select id from learner_events order by at, id limit 1)`)).returning({ id: learnerEvents.id });
    const lt_ = await tx.delete(learnerTime).where(and(lt(learnerTime.bucket, insightCutoff), sql`${learnerTime.bucket} > (select min(bucket) from learner_time)`)).returning({ b: learnerTime.bucket });
    const vw = await tx.delete(videoWatch).where(lt(videoWatch.lastAt, insightCutoff)).returning({ u: videoWatch.userId });
    return { emails: emails.length, usage: usage.length, events: events.length, insights: { events: le.length, time: lt_.length, watch: vw.length } };
  });
}
