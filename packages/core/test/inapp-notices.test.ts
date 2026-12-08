import { describe, expect, it } from 'vitest';
import {
  MOBILE_NUMBER_NOTICE,
  bannerNotice,
  cleanNoticeHref,
  learnerNotices,
  noticeDeliveredTo,
  noticeDraft,
  noticeReach,
  publishNotice,
  unreadCount,
} from '../src/inapp-notices';
import type { NoticeRecord } from '../src/inapp-notices';

const learner = (cohortId: string | null) => ({ kind: 'learner', cohortId });

const published = (over: Partial<NoticeRecord> = {}): NoticeRecord => ({
  ...MOBILE_NUMBER_NOTICE,
  id: 'n1',
  status: 'published',
  publishedAt: MOBILE_NUMBER_NOTICE.createdAt + 1000,
  ...over,
});

describe('the seeded mobile-number announcement (D-293)', () => {
  it('is a draft from Connor, with the account page as its link, and it is not delivered', () => {
    expect(MOBILE_NUMBER_NOTICE).toMatchObject({
      id: 'notice_add_mobile',
      title: 'Add Your Mobile Number',
      senderName: 'Connor Leiva',
      ctaLabel: 'Add My Number',
      ctaHref: '/learn/account',
      audience: 'all',
      cohortId: null,
      status: 'draft',
      publishedAt: null,
    });
    expect(MOBILE_NUMBER_NOTICE.body).toBe(
      'I want to make sure you never miss a live build or a reminder. Add your mobile number and check the text box so we can reach you by text. It takes 30 seconds.',
    );
    expect(noticeDeliveredTo(MOBILE_NUMBER_NOTICE, learner('any'))).toBe(false);
    expect(learnerNotices([MOBILE_NUMBER_NOTICE], new Map(), learner('any'))).toEqual([]);
  });
});

describe('noticeDraft', () => {
  const base = {
    title: 'Add Your Mobile Number',
    body: 'Please add it.',
    senderName: 'Connor Leiva',
    ctaLabel: 'Add My Number',
    ctaHref: '/learn/account',
    audience: 'all',
    cohortId: null,
  };

  it('trims a draft and keeps a learner-portal link', () => {
    expect(noticeDraft({ ...base, title: '  Hello  ', ctaHref: '/learn/account?from=notice' })).toEqual({
      ok: true,
      value: { ...base, title: 'Hello', ctaHref: '/learn/account?from=notice', ctaLabel: 'Add My Number' },
    });
  });

  it('allows a draft with no button', () => {
    expect(noticeDraft({ ...base, ctaLabel: '  ', ctaHref: '' }).ok).toBe(true);
  });

  it('refuses a half button, an outside link, and a cohort with no cohort', () => {
    expect(noticeDraft({ ...base, ctaLabel: '', ctaHref: '/learn/account' })).toMatchObject({ ok: false, field: 'cta' });
    expect(noticeDraft({ ...base, ctaHref: 'https://example.com' })).toMatchObject({ ok: false, field: 'cta' });
    expect(noticeDraft({ ...base, ctaHref: '//evil.example/learn/account' })).toMatchObject({ ok: false, field: 'cta' });
    expect(noticeDraft({ ...base, ctaHref: '/admin/cohort/x/notifications' })).toMatchObject({ ok: false, field: 'cta' });
    expect(noticeDraft({ ...base, audience: 'cohort', cohortId: null })).toMatchObject({ ok: false, field: 'audience' });
    expect(noticeDraft({ ...base, title: '' })).toMatchObject({ ok: false, field: 'title' });
  });

  it('cleans a portal path and drops a path that leaves the portal', () => {
    expect(cleanNoticeHref('/learn/account')).toBe('/learn/account');
    expect(cleanNoticeHref('/learn/../admin')).toBeNull();
  });
});

describe('who sees a published announcement', () => {
  it('reaches every learner when it is for all, including a test account, and not staff', () => {
    const row = published({ audience: 'all', cohortId: null });
    expect(noticeDeliveredTo(row, learner('a'))).toBe(true);
    expect(noticeDeliveredTo(row, learner('b'))).toBe(true);
    expect(noticeDeliveredTo(row, { kind: 'staff', cohortId: null })).toBe(false);
  });

  it('reaches only the named cohort', () => {
    const row = published({ audience: 'cohort', cohortId: 'cohort_a' });
    expect(noticeDeliveredTo(row, learner('cohort_a'))).toBe(true);
    expect(noticeDeliveredTo(row, learner('cohort_b'))).toBe(false);
    expect(noticeDeliveredTo(row, learner(null))).toBe(false);
  });

  it('lists newest first, with read state, and the banner is only the newest unread', () => {
    const older = published({ id: 'older', publishedAt: 10 });
    const newer = published({ id: 'newer', publishedAt: 20 });
    const list = learnerNotices([older, newer], new Map([['newer', { readAt: null, bannerDismissedAt: 1 }]]), learner('a'));
    expect(list.map((n) => n.id)).toEqual(['newer', 'older']);
    expect(unreadCount(list)).toBe(2);
    expect(bannerNotice(list)).toBeNull();
    const open = learnerNotices([older, newer], new Map([['newer', { readAt: 1, bannerDismissedAt: null }]]), learner('a'));
    expect(bannerNotice(open)?.id).toBe('older');
    expect(unreadCount(open)).toBe(1);
  });

  it('publishes a draft once and refuses a second publish', () => {
    const out = publishNotice(MOBILE_NUMBER_NOTICE, 50);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value).toMatchObject({ status: 'published', publishedAt: 50, title: MOBILE_NUMBER_NOTICE.title });
    expect(publishNotice(out.value, 60).ok).toBe(false);
  });

  it('counts active learners and leaves out test accounts and invited people', () => {
    const people = [
      { status: 'active', cohortId: 'a', test: false },
      { status: 'active', cohortId: 'a', test: true },
      { status: 'invited', cohortId: 'a', test: false },
      { status: 'active', cohortId: 'b', test: false },
    ];
    expect(noticeReach(people, 'all', null)).toBe(2);
    expect(noticeReach(people, 'cohort', 'a')).toBe(1);
    expect(noticeReach(people, 'cohort', 'b')).toBe(1);
  });
});
