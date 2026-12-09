// D-293: in-app announcements. Learners read published ones. Staff with `announce` save drafts and publish
// them. Publishing is its own request. Nothing in this file sends email, text, or any other message.
//
//   GET  /api/me/notices                  published announcements for the signed-in learner
//   POST /api/me/notices/:id/read         mark one read. The first time sticks while it stays read.
//   POST /api/me/notices/:id/unread       D-294: the learner's own Mark as Unread. Clears their read time, nothing else.
//   POST /api/me/notices/:id/dismiss      hide the banner. The announcement stays unread.
//   GET  /api/admin/notices               every announcement, drafts included, for staff who may announce
//   POST /api/admin/notices               save a new draft
//   PUT  /api/admin/notices/:id           update a draft
//   POST /api/admin/notices/:id/publish   publish a draft. Learners see it only after this.

import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, learnerNotices, noticeDeliveredTo, noticeDraft, noticeReach, publishNotice } from '@ai/core';
import type { LearnerNotice, NoticeRecord, NoticeState } from '@ai/core';
import { requireJsonSameOrigin, requireSession, viewerOrThrow } from '../auth';
import type { SessionViewer } from '../auth';
import { audit } from '../console/audit';
import { staffActor } from '../console/guard';
import { getDb } from '../db/client';
import type { Database } from '../db/client';
import { loadDb } from '../db/io';
import { cohorts, inappNoticeState, inappNotices, users } from '../db/schema';
import { clock, newIds } from '../lib/clock';

export const LEARNER_NOTICES_PATH = '/api/me/notices';
export const LEARNER_NOTICE_READ_PATH = '/api/me/notices/:id/read';
export const LEARNER_NOTICE_UNREAD_PATH = '/api/me/notices/:id/unread';
export const LEARNER_NOTICE_DISMISS_PATH = '/api/me/notices/:id/dismiss';
export const ADMIN_NOTICES_PATH = '/api/admin/notices';
export const ADMIN_NOTICE_PATH = '/api/admin/notices/:id';
export const ADMIN_NOTICE_PUBLISH_PATH = '/api/admin/notices/:id/publish';

const FORBIDDEN = 'You don’t have permission to do that.';

const draftBody = z.strictObject({
  title: z.string().max(400),
  body: z.string().max(4000),
  senderName: z.string().max(200),
  ctaLabel: z.string().max(80),
  ctaHref: z.string().max(300),
  audience: z.enum(['all', 'cohort']),
  cohortId: z.string().max(80).nullable(),
});

type NoticeRow = typeof inappNotices.$inferSelect;

const recordOf = (row: NoticeRow): NoticeRecord => ({
  id: row.id,
  title: row.title,
  body: row.body,
  senderName: row.senderName,
  ctaLabel: row.ctaLabel,
  ctaHref: row.ctaHref,
  audience: row.audience === 'cohort' ? 'cohort' : 'all',
  cohortId: row.cohortId,
  status: row.status === 'published' ? 'published' : 'draft',
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  publishedAt: row.publishedAt,
  createdBy: row.createdBy,
});

const summaryOf = (row: NoticeRecord) => ({
  title: row.title,
  status: row.status,
  audience: row.audience,
  cohortId: row.cohortId,
  senderName: row.senderName,
  ctaLabel: row.ctaLabel,
  ctaHref: row.ctaHref,
});

async function reachFor(db: Database, audience: NoticeRecord['audience'], cohortId: string | null): Promise<number> {
  const people = await db.select({ status: users.status, cohortId: users.cohortId, test: users.isTest, kind: users.kind }).from(users);
  return noticeReach(
    people.filter((p) => p.kind === 'learner').map((p) => ({ status: p.status ?? '', cohortId: p.cohortId, test: p.test })),
    audience,
    cohortId,
  );
}

async function learnerRow(db: Database, userId: string): Promise<{ kind: string; cohortId: string | null } | null> {
  const [row] = await db.select({ kind: users.kind, cohortId: users.cohortId }).from(users).where(eq(users.id, userId)).limit(1);
  return row ?? null;
}

async function publishedFor(db: Database, userId: string): Promise<LearnerNotice[]> {
  const who = await learnerRow(db, userId);
  if (!who) return [];
  const rows = (await db.select().from(inappNotices)).map(recordOf);
  const states = await db.select().from(inappNoticeState).where(eq(inappNoticeState.userId, userId));
  const byId = new Map<string, NoticeState>(states.map((s) => [s.noticeId, { readAt: s.readAt, bannerDismissedAt: s.bannerDismissedAt }]));
  return learnerNotices(rows, byId, who);
}

/** Staff who hold `announce`, or a 403 already sent. */
async function staffWhoCanAnnounce(req: FastifyRequest, reply: FastifyReply): Promise<{ viewer: SessionViewer } | null> {
  const viewer = viewerOrThrow(req);
  reply.header('cache-control', 'no-store');
  if (viewer.actor.kind !== 'staff' || !can(await loadDb(getDb()), viewer.actor, 'announce') || !staffActor(viewer)) {
    await reply.code(403).send({ error: FORBIDDEN });
    return null;
  }
  return { viewer };
}

const json = { preHandler: [requireSession, requireJsonSameOrigin] };

export function registerNoticeRoutes(app: FastifyInstance): void {
  app.get(LEARNER_NOTICES_PATH, { preHandler: requireSession }, async (req, reply): Promise<FastifyReply> => {
    const { actor } = viewerOrThrow(req);
    reply.header('cache-control', 'no-store');
    if (actor.kind !== 'learner') return reply.code(200).send({ notices: [] });
    return reply.code(200).send({ notices: await publishedFor(getDb(), actor.userId) });
  });

  const mark = (kind: 'read' | 'unread' | 'banner') =>
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply): Promise<FastifyReply> => {
      const { actor } = viewerOrThrow(req);
      reply.header('cache-control', 'no-store');
      if (actor.kind !== 'learner') return reply.code(403).send({ error: FORBIDDEN });
      const db = getDb();
      const who = await learnerRow(db, actor.userId);
      const [row] = await db.select().from(inappNotices).where(eq(inappNotices.id, req.params.id)).limit(1);
      const notice = row ? recordOf(row) : null;
      if (!who || !notice || !noticeDeliveredTo(notice, who)) return reply.code(404).send({ error: 'No notification.' });
      const now = clock.now();
      const [prev] = await db
        .select()
        .from(inappNoticeState)
        .where(and(eq(inappNoticeState.noticeId, notice.id), eq(inappNoticeState.userId, actor.userId)))
        .limit(1);
      // D-294: unread clears this learner's read time. The banner's dismissal is its own column and stays.
      const readAt = kind === 'unread' ? null : kind === 'read' ? (prev?.readAt ?? now) : (prev?.readAt ?? null);
      const bannerDismissedAt = kind === 'banner' ? (prev?.bannerDismissedAt ?? now) : (prev?.bannerDismissedAt ?? null);
      await db
        .insert(inappNoticeState)
        .values({ noticeId: notice.id, userId: actor.userId, readAt, bannerDismissedAt })
        .onConflictDoUpdate({
          target: [inappNoticeState.noticeId, inappNoticeState.userId],
          set: { readAt, bannerDismissedAt },
        });
      const [saved] = await db
        .select()
        .from(inappNoticeState)
        .where(and(eq(inappNoticeState.noticeId, notice.id), eq(inappNoticeState.userId, actor.userId)))
        .limit(1);
      return reply.code(200).send({
        id: notice.id,
        read: saved?.readAt != null,
        readAt: saved?.readAt ?? null,
        bannerDismissed: saved?.bannerDismissedAt != null,
      });
    };

  app.post<{ Params: { id: string } }>(LEARNER_NOTICE_READ_PATH, json, (req, reply) => mark('read')(req, reply));
  app.post<{ Params: { id: string } }>(LEARNER_NOTICE_UNREAD_PATH, json, (req, reply) => mark('unread')(req, reply));
  app.post<{ Params: { id: string } }>(LEARNER_NOTICE_DISMISS_PATH, json, (req, reply) => mark('banner')(req, reply));

  app.get(ADMIN_NOTICES_PATH, { preHandler: requireSession }, async (req, reply): Promise<FastifyReply> => {
    if (!(await staffWhoCanAnnounce(req, reply))) return reply;
    const db = getDb();
    const rows = (await db.select().from(inappNotices)).map(recordOf).sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
    const notices = [];
    for (const row of rows) notices.push({ ...row, reach: await reachFor(db, row.audience, row.cohortId) });
    return reply.code(200).send({ notices });
  });

  app.post(ADMIN_NOTICES_PATH, json, async (req, reply): Promise<FastifyReply> => {
    const staff = await staffWhoCanAnnounce(req, reply);
    if (!staff) return reply;
    const parsed = draftBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Check the announcement and try again.' });
    const check = noticeDraft(parsed.data);
    if (!check.ok) return reply.code(422).send({ error: check.error, field: check.field });
    const db = getDb();
    if (check.value.cohortId !== null) {
      const [cohort] = await db.select({ id: cohorts.id }).from(cohorts).where(eq(cohorts.id, check.value.cohortId)).limit(1);
      if (!cohort) return reply.code(404).send({ error: 'No cohort with that id.' });
    }
    const now = clock.now();
    const id = newIds()('n');
    const row: NoticeRecord = { id, ...check.value, status: 'draft', createdAt: now, updatedAt: now, publishedAt: null, createdBy: staff.viewer.user.id };
    const actor = staffActor(staff.viewer)!;
    await db.transaction(async (tx) => {
      await tx.insert(inappNotices).values(row);
      await audit(req, { action: 'announce.create', outcome: 'ok', actor, target: { type: 'inapp_notice', id, label: row.title }, after: summaryOf(row) }, tx);
    });
    return reply.code(201).send({ ...row, reach: await reachFor(db, row.audience, row.cohortId) });
  });

  app.put(ADMIN_NOTICE_PATH, json, async (req: FastifyRequest<{ Params: { id: string } }>, reply): Promise<FastifyReply> => {
    const staff = await staffWhoCanAnnounce(req, reply);
    if (!staff) return reply;
    const parsed = draftBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Check the announcement and try again.' });
    const check = noticeDraft(parsed.data);
    if (!check.ok) return reply.code(422).send({ error: check.error, field: check.field });
    const db = getDb();
    const [existing] = await db.select().from(inappNotices).where(eq(inappNotices.id, req.params.id)).limit(1);
    if (!existing) return reply.code(404).send({ error: 'No announcement with that id.' });
    const before = recordOf(existing);
    if (before.status !== 'draft') return reply.code(409).send({ error: 'A published announcement stays as it was sent.' });
    if (check.value.cohortId !== null) {
      const [cohort] = await db.select({ id: cohorts.id }).from(cohorts).where(eq(cohorts.id, check.value.cohortId)).limit(1);
      if (!cohort) return reply.code(404).send({ error: 'No cohort with that id.' });
    }
    const now = clock.now();
    const next: NoticeRecord = { ...before, ...check.value, updatedAt: now, status: 'draft', publishedAt: null };
    const actor = staffActor(staff.viewer)!;
    await db.transaction(async (tx) => {
      await tx.update(inappNotices).set({ ...check.value, updatedAt: now }).where(and(eq(inappNotices.id, before.id), eq(inappNotices.status, 'draft')));
      await audit(req, { action: 'announce.update', outcome: 'ok', actor, target: { type: 'inapp_notice', id: before.id, label: next.title }, before: summaryOf(before), after: summaryOf(next) }, tx);
    });
    return reply.code(200).send({ ...next, reach: await reachFor(db, next.audience, next.cohortId) });
  });

  app.post(ADMIN_NOTICE_PUBLISH_PATH, json, async (req: FastifyRequest<{ Params: { id: string } }>, reply): Promise<FastifyReply> => {
    const staff = await staffWhoCanAnnounce(req, reply);
    if (!staff) return reply;
    const db = getDb();
    const [existing] = await db.select().from(inappNotices).where(eq(inappNotices.id, req.params.id)).limit(1);
    if (!existing) return reply.code(404).send({ error: 'No announcement with that id.' });
    const before = recordOf(existing);
    const now = clock.now();
    const next = publishNotice(before, now);
    if (!next.ok) return reply.code(409).send({ error: next.error });
    const actor = staffActor(staff.viewer)!;
    let published = false;
    await db.transaction(async (tx) => {
      const updated = await tx
        .update(inappNotices)
        .set({ status: 'published', publishedAt: now, updatedAt: now })
        .where(and(eq(inappNotices.id, before.id), eq(inappNotices.status, 'draft')))
        .returning({ id: inappNotices.id });
      if (updated.length !== 1) return;
      published = true;
      await audit(
        req,
        { action: 'announce.publish', outcome: 'ok', actor, target: { type: 'inapp_notice', id: before.id, label: before.title }, before: summaryOf(before), after: summaryOf(next.value) },
        tx,
      );
    });
    if (!published) return reply.code(409).send({ error: 'Only a draft can be published.' });
    return reply.code(200).send({ ...next.value, reach: await reachFor(db, next.value.audience, next.value.cohortId) });
  });
}
