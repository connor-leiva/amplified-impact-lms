// In-app announcements (D-293). A draft is never shown to a learner. Publishing is a separate step and
// does not send email, text, or any other message. The first one is seeded unpublished.

export const NOTICE_TITLE_MAX = 120;
export const NOTICE_BODY_MAX = 2000;
export const NOTICE_SENDER_MAX = 80;
export const NOTICE_CTA_MAX = 40;
export const NOTICE_HREF_MAX = 200;

export type NoticeAudience = 'all' | 'cohort';
export type NoticeStatus = 'draft' | 'published';

/** One announcement as it is stored. `publishedAt` is null while it is a draft. */
export interface NoticeRecord {
  id: string;
  title: string;
  body: string;
  senderName: string;
  ctaLabel: string | null;
  ctaHref: string | null;
  audience: NoticeAudience;
  cohortId: string | null;
  status: NoticeStatus;
  createdAt: number;
  updatedAt: number;
  publishedAt: number | null;
  createdBy: string | null;
}

/** What a learner's bell shows. Drafts never appear here. */
export interface LearnerNotice {
  id: string;
  title: string;
  body: string;
  senderName: string;
  ctaLabel: string | null;
  ctaHref: string | null;
  publishedAt: number;
  read: boolean;
  bannerDismissed: boolean;
}

export interface NoticeContent {
  title: string;
  body: string;
  senderName: string;
  ctaLabel: string | null;
  ctaHref: string | null;
  audience: NoticeAudience;
  cohortId: string | null;
}

export type NoticeCheck = { ok: true; value: NoticeContent } | { ok: false; field: 'title' | 'body' | 'sender' | 'cta' | 'audience'; error: string };

/** The seeded announcement. It stays a draft until someone publishes it in the admin. */
export const MOBILE_NUMBER_NOTICE: NoticeRecord = {
  id: 'notice_add_mobile',
  title: 'Add Your Mobile Number',
  body: 'I want to make sure you never miss a live build or a reminder. Add your mobile number and check the text box so we can reach you by text. It takes 30 seconds.',
  senderName: 'Connor Leiva',
  ctaLabel: 'Add My Number',
  ctaHref: '/learn/account',
  audience: 'all',
  cohortId: null,
  status: 'draft',
  createdAt: 1796752800000,
  updatedAt: 1796752800000,
  publishedAt: null,
  createdBy: null,
};

const LEARN_ORIGIN = 'https://learn.amplifiedimpact.io';

/** A learner-portal path, or null. External, protocol-relative, and admin paths are refused. */
export function cleanNoticeHref(raw: string): string | null {
  const s = raw.trim();
  if (!s.startsWith('/learn') || s.startsWith('//') || /[\s\\]/.test(s) || s.includes('//')) return null;
  let url: URL;
  try {
    url = new URL(s, LEARN_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== LEARN_ORIGIN) return null;
  if (url.pathname !== '/learn' && !url.pathname.startsWith('/learn/')) return null;
  const href = `${url.pathname}${url.search}${url.hash}`;
  return href.length <= NOTICE_HREF_MAX ? href : null;
}

/** The form, trimmed. A draft may be saved only when this succeeds. */
export function noticeDraft(input: {
  title: string;
  body: string;
  senderName: string;
  ctaLabel: string;
  ctaHref: string;
  audience: string;
  cohortId: string | null;
}): NoticeCheck {
  const title = input.title.trim();
  const body = input.body.trim();
  const senderName = input.senderName.trim();
  const ctaLabel = input.ctaLabel.trim();
  const ctaHref = input.ctaHref.trim();
  if (!title) return { ok: false, field: 'title', error: 'Add a title.' };
  if (title.length > NOTICE_TITLE_MAX) return { ok: false, field: 'title', error: 'The title is too long.' };
  if (!body) return { ok: false, field: 'body', error: 'Add a message.' };
  if (body.length > NOTICE_BODY_MAX) return { ok: false, field: 'body', error: 'The message is too long.' };
  if (!senderName) return { ok: false, field: 'sender', error: 'Add a sender.' };
  if (senderName.length > NOTICE_SENDER_MAX) return { ok: false, field: 'sender', error: 'The sender name is too long.' };
  if ((ctaLabel === '') !== (ctaHref === '')) return { ok: false, field: 'cta', error: 'Add a button label and a link, or leave both blank.' };
  if (ctaLabel.length > NOTICE_CTA_MAX) return { ok: false, field: 'cta', error: 'The button label is too long.' };
  let href: string | null = null;
  if (ctaHref !== '') {
    href = cleanNoticeHref(ctaHref);
    if (!href) return { ok: false, field: 'cta', error: 'The link has to be a page in the learner portal.' };
  }
  if (input.audience !== 'all' && input.audience !== 'cohort') return { ok: false, field: 'audience', error: 'Choose all learners or a cohort.' };
  if (input.audience === 'cohort' && !input.cohortId) return { ok: false, field: 'audience', error: 'Choose a cohort.' };
  if (input.audience === 'all' && input.cohortId) return { ok: false, field: 'audience', error: 'An announcement for all learners does not name a cohort.' };
  return {
    ok: true,
    value: {
      title,
      body,
      senderName,
      ctaLabel: ctaLabel === '' ? null : ctaLabel,
      ctaHref: href,
      audience: input.audience,
      cohortId: input.audience === 'cohort' ? input.cohortId : null,
    },
  };
}

/** A draft becomes published at `now`. A published row cannot be published again. */
export function publishNotice(notice: NoticeRecord, now: number): { ok: true; value: NoticeRecord } | { ok: false; error: string } {
  if (notice.status !== 'draft' || notice.publishedAt !== null) return { ok: false, error: 'Only a draft can be published.' };
  if (!notice.title.trim() || !notice.body.trim()) return { ok: false, error: 'Add a title and a message before publishing.' };
  return { ok: true, value: { ...notice, status: 'published', publishedAt: now, updatedAt: now } };
}

export interface NoticeLearner {
  kind: string;
  cohortId: string | null;
}

/** Whether a published announcement is for this learner. A draft is never delivered. Test accounts are included. */
export function noticeDeliveredTo(notice: Pick<NoticeRecord, 'status' | 'audience' | 'cohortId'>, learner: NoticeLearner): boolean {
  if (notice.status !== 'published') return false;
  if (learner.kind !== 'learner') return false;
  if (notice.audience === 'all') return true;
  return notice.cohortId !== null && learner.cohortId === notice.cohortId;
}

export interface NoticeState {
  readAt: number | null;
  bannerDismissedAt: number | null;
}

/** Published announcements this learner should see, newest first. */
export function learnerNotices(
  notices: readonly NoticeRecord[],
  states: ReadonlyMap<string, NoticeState>,
  learner: NoticeLearner,
): LearnerNotice[] {
  return notices
    .filter((n) => noticeDeliveredTo(n, learner) && n.publishedAt !== null)
    .slice()
    .sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0) || a.id.localeCompare(b.id))
    .map((n) => {
      const state = states.get(n.id);
      return {
        id: n.id,
        title: n.title,
        body: n.body,
        senderName: n.senderName,
        ctaLabel: n.ctaLabel,
        ctaHref: n.ctaHref,
        publishedAt: n.publishedAt!,
        read: state?.readAt != null,
        bannerDismissed: state?.bannerDismissedAt != null,
      };
    });
}

export const unreadCount = (list: readonly LearnerNotice[]): number => list.filter((n) => !n.read).length;

/**
 * The banner is the newest unread announcement, unless its banner was dismissed. Dismissing it does not mark it
 * read, and it does not fall through to an older one.
 */
export function bannerNotice(list: readonly LearnerNotice[]): LearnerNotice | null {
  const unread = list.find((n) => !n.read);
  if (!unread || unread.bannerDismissed) return null;
  return unread;
}

export interface ReachPerson {
  status: string;
  cohortId: string | null;
  test?: boolean;
}

/** How many people a report would count: active learners in the audience, leaving out test accounts. */
export function noticeReach(people: readonly ReachPerson[], audience: NoticeAudience, cohortId: string | null): number {
  return people.filter((p) => p.status === 'active' && !p.test && (audience === 'all' || (cohortId !== null && p.cohortId === cohortId))).length;
}
