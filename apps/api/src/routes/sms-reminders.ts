// Session reminder texts. An Owner or an Admin schedules one for a cohort session, with the message they
// write, and can cancel it until its time comes. The SMS loop queues and sends it. Nothing in this file calls Twilio.
//
//   GET  /api/admin/cohorts/:cohortId/sms-reminders
//   POST /api/admin/cohorts/:cohortId/sms-reminders
//   POST /api/admin/cohorts/:cohortId/sms-reminders/:id/cancel

import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { canScheduleSmsReminder, reminderScheduleError } from '@ai/core';
import type { ReminderCounts } from '@ai/core';
import { requireJsonSameOrigin, requireSession, viewerOrThrow } from '../auth';
import { audit } from '../console/audit';
import { staffActor } from '../console/guard';
import type { AuditActor } from '../console/audit';
import { getDb } from '../db/client';
import type { Database } from '../db/client';
import { sessions, smsMessages, smsSessionReminders } from '../db/schema';
import { clock, newIds } from '../lib/clock';

export const SMS_REMINDERS_PATH = '/api/admin/cohorts/:cohortId/sms-reminders';
export const SMS_REMINDER_CANCEL_PATH = '/api/admin/cohorts/:cohortId/sms-reminders/:id/cancel';

const FORBIDDEN = 'Only an Owner or an Admin can schedule a text.';

const scheduleBody = z.strictObject({
  sessionId: z.string().max(80),
  body: z.string().max(4000),
  sendAt: z.number().finite(),
});

type ReminderRow = typeof smsSessionReminders.$inferSelect;

const countsOf = (states: readonly string[]): ReminderCounts => {
  const counts: ReminderCounts = { waiting: 0, sent: 0, skipped: 0, notSent: 0 };
  for (const state of states) {
    if (state === 'pending' || state === 'sending') counts.waiting += 1;
    else if (state === 'sent') counts.sent += 1;
    else if (state === 'suppressed') counts.skipped += 1;
    else counts.notSent += 1;
  }
  return counts;
};

async function views(db: Database, rows: readonly ReminderRow[]) {
  const ids = rows.map((r) => r.id);
  const sessionIds = [...new Set(rows.map((r) => r.sessionId))];
  const titles = new Map<string, string>();
  if (sessionIds.length) {
    const found = await db.select({ id: sessions.id, title: sessions.title }).from(sessions).where(inArray(sessions.id, sessionIds));
    for (const s of found) titles.set(s.id, s.title);
  }
  const states = ids.length
    ? await db.select({ reminderId: smsMessages.reminderId, state: smsMessages.state }).from(smsMessages).where(inArray(smsMessages.reminderId, ids))
    : [];
  const byReminder = new Map<string, string[]>();
  for (const s of states) {
    if (!s.reminderId) continue;
    const list = byReminder.get(s.reminderId) ?? [];
    list.push(s.state);
    byReminder.set(s.reminderId, list);
  }
  return rows.map((row) => ({
    id: row.id,
    cohortId: row.cohortId,
    sessionId: row.sessionId,
    sessionTitle: titles.get(row.sessionId) ?? 'Session',
    body: row.body,
    sendAt: row.sendAt,
    status: row.status,
    createdAt: row.createdAt,
    cancelledAt: row.cancelledAt,
    counts: countsOf(byReminder.get(row.id) ?? []),
  }));
}

/** An Owner or an Admin, or a 403 already sent. A staff member who is neither is written to the audit log. */
async function staffWhoCanSchedule(
  req: FastifyRequest,
  reply: FastifyReply,
  action: 'sms.reminder_schedule' | 'sms.reminder_cancel',
): Promise<{ actor: Extract<AuditActor, { source: 'staff' }> } | null> {
  const viewer = viewerOrThrow(req);
  reply.header('cache-control', 'no-store');
  const actor = staffActor(viewer);
  if (!actor || !canScheduleSmsReminder(actor.role)) {
    if (actor) {
      await audit(req, { action, outcome: 'denied', actor, target: { type: 'sms_session_reminder' } });
    }
    await reply.code(403).send({ error: FORBIDDEN });
    return null;
  }
  return { actor };
}

const json = { preHandler: [requireSession, requireJsonSameOrigin] };

export function registerSmsReminderRoutes(app: FastifyInstance): void {
  app.get<{ Params: { cohortId: string } }>(SMS_REMINDERS_PATH, { preHandler: requireSession }, async (req, reply) => {
    if (!(await staffWhoCanSchedule(req, reply, 'sms.reminder_schedule'))) return reply;
    const rows = await getDb()
      .select()
      .from(smsSessionReminders)
      .where(eq(smsSessionReminders.cohortId, req.params.cohortId))
      .orderBy(asc(smsSessionReminders.sendAt), asc(smsSessionReminders.id));
    return reply.code(200).send({ reminders: await views(getDb(), rows) });
  });

  app.post<{ Params: { cohortId: string } }>(SMS_REMINDERS_PATH, json, async (req, reply) => {
    const staff = await staffWhoCanSchedule(req, reply, 'sms.reminder_schedule');
    if (!staff) return reply;
    const parsed = scheduleBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Check the text and try again.' });
    const now = clock.now();
    const problem = reminderScheduleError(parsed.data, now);
    if (problem) return reply.code(422).send({ error: problem });
    const db = getDb();
    const cohortId = req.params.cohortId;
    const [session] = await db.select({ id: sessions.id, title: sessions.title, cohortId: sessions.cohortId }).from(sessions).where(eq(sessions.id, parsed.data.sessionId)).limit(1);
    if (!session || session.cohortId !== cohortId) return reply.code(422).send({ error: 'Pick a session in this cohort.' });
    const id = newIds()('sr');
    const body = parsed.data.body.trim();
    const row: ReminderRow = {
      id,
      cohortId,
      sessionId: session.id,
      body,
      sendAt: parsed.data.sendAt,
      status: 'scheduled',
      createdBy: staff.actor.userId,
      createdAt: now,
      cancelledBy: null,
      cancelledAt: null,
    };
    await db.transaction(async (tx) => {
      await tx.insert(smsSessionReminders).values(row);
      await audit(
        req,
        {
          action: 'sms.reminder_schedule',
          outcome: 'ok',
          actor: staff.actor,
          target: { type: 'sms_session_reminder', id, label: session.title },
          after: { sessionId: session.id, sendAt: row.sendAt, body },
        },
        tx,
      );
    });
    const [view] = await views(db, [row]);
    return reply.code(201).send(view);
  });

  app.post<{ Params: { cohortId: string; id: string } }>(SMS_REMINDER_CANCEL_PATH, json, async (req, reply) => {
    const staff = await staffWhoCanSchedule(req, reply, 'sms.reminder_cancel');
    if (!staff) return reply;
    const db = getDb();
    const { cohortId, id } = req.params;
    const [existing] = await db.select().from(smsSessionReminders).where(and(eq(smsSessionReminders.id, id), eq(smsSessionReminders.cohortId, cohortId))).limit(1);
    if (!existing) return reply.code(404).send({ error: 'No text with that id.' });
    if (existing.status !== 'scheduled') return reply.code(409).send({ error: 'That text is no longer scheduled.' });
    const now = clock.now();
    const [session] = await db.select({ title: sessions.title }).from(sessions).where(eq(sessions.id, existing.sessionId)).limit(1);
    let cancelled: ReminderRow | undefined;
    await db.transaction(async (tx) => {
      const [row] = await tx
        .update(smsSessionReminders)
        .set({ status: 'cancelled', cancelledAt: now, cancelledBy: staff.actor.userId })
        .where(and(eq(smsSessionReminders.id, id), eq(smsSessionReminders.cohortId, cohortId), eq(smsSessionReminders.status, 'scheduled')))
        .returning();
      cancelled = row;
      if (!row) return;
      await audit(
        req,
        {
          action: 'sms.reminder_cancel',
          outcome: 'ok',
          actor: staff.actor,
          target: { type: 'sms_session_reminder', id, label: session?.title ?? 'Session' },
          before: { status: 'scheduled', sendAt: existing.sendAt, body: existing.body },
          after: { status: 'cancelled' },
        },
        tx,
      );
    });
    if (!cancelled) return reply.code(409).send({ error: 'That text is no longer scheduled.' });
    const [view] = await views(db, [cancelled]);
    return reply.code(200).send(view);
  });
}
