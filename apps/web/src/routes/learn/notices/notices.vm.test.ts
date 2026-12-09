import { describe, expect, it } from 'vitest';
import type { LearnerNotice } from '@ai/core';
import { bellBadge, bellLabel, nextBuildOf, noticeAvatar, noticeEvent, noticeGroups, noticeKind, unreadChip } from './notices.vm';

const NOW = Date.parse('2026-12-10T20:00:00Z'); // Thu, Dec 10, 1:00 PM Mountain
const HOUR = 3_600_000;
const notice = (over: Partial<LearnerNotice>): LearnerNotice => ({
  id: 'n1',
  title: 'Add Your Mobile Number',
  body: 'Body.',
  senderName: 'Connor Leiva',
  ctaLabel: null,
  ctaHref: null,
  publishedAt: NOW - 2 * HOUR,
  read: false,
  bannerDismissed: false,
  ...over,
});

describe('the bell (D-294)', () => {
  it('shows 1 to 9, then 9+, and nothing at zero', () => {
    expect(bellBadge(0)).toBeNull();
    expect(bellBadge(1)).toBe('1');
    expect(bellBadge(9)).toBe('9');
    expect(bellBadge(10)).toBe('9+');
    expect(bellBadge(42)).toBe('9+');
  });

  it('says the count in its name, in full past nine', () => {
    expect(bellLabel(0)).toBe('Notifications, no unread');
    expect(bellLabel(1)).toBe('Notifications, 1 unread');
    expect(bellLabel(12)).toBe('Notifications, 12 unread');
  });

  it('the header chip counts the unread and goes when there are none', () => {
    expect(unreadChip(2)).toBe('2 Unread');
    expect(unreadChip(0)).toBeNull();
  });
});

describe('the sender (D-294)', () => {
  it('a person draws their initials, the program draws the brand tile', () => {
    expect(noticeAvatar('Connor Leiva')).toEqual({ kind: 'person', initials: 'CL' });
    expect(noticeAvatar('Amplified AI Accelerator')).toEqual({ kind: 'system', icon: 'radio' });
    expect(noticeAvatar('  amplified impact ')).toEqual({ kind: 'system', icon: 'radio' });
  });
});

describe('the rows (D-294)', () => {
  it('groups by day, never by read state, and keeps the order it was given', () => {
    const groups = noticeGroups(
      [
        notice({ id: 'a', read: true, publishedAt: NOW - 1 * HOUR }),
        notice({ id: 'b', read: false, publishedAt: NOW - 5 * HOUR }),
        notice({ id: 'c', read: false, publishedAt: NOW - 30 * HOUR }),
        notice({ id: 'd', read: true, publishedAt: NOW - 9 * 24 * HOUR }),
      ],
      NOW,
    );
    expect(groups.map((g) => [g.label, g.rows.map((r) => r.id)])).toEqual([
      ['Today', ['a', 'b']],
      ['Earlier', ['c', 'd']],
    ]);
    expect(groups[0]!.rows.map((r) => r.unread)).toEqual([false, true]);
  });

  it('leaves out a day with no rows', () => {
    expect(noticeGroups([notice({ publishedAt: NOW - 50 * HOUR })], NOW).map((g) => g.label)).toEqual(['Earlier']);
    expect(noticeGroups([], NOW)).toEqual([]);
  });

  it('a row has the relative time, the full date for the tooltip and the open row, and the link when both parts are set', () => {
    const [row] = noticeGroups([notice({ ctaLabel: 'Add My Number', ctaHref: '/learn/account' })], NOW)[0]!.rows;
    expect(row!.rel).toBe('2h ago');
    expect(row!.abs).toContain('Dec 10');
    expect(row!.iso).toBe('2026-12-10T18:00:00.000Z');
    expect(row!.cta).toEqual({ label: 'Add My Number', href: '/learn/account' });
    expect(noticeGroups([notice({ ctaLabel: 'Add My Number', ctaHref: null })], NOW)[0]!.rows[0]!.cta).toBeNull();
  });
});

describe('the empty state’s next live build (D-294)', () => {
  it('is the session’s day, title and time, with its calendar choices', () => {
    const cal = [{ icon: 'cal', label: 'Google Calendar', href: 'https://calendar.google.com/' }];
    const next = nextBuildOf({ title: 'Numbers on the 5th', start: Date.parse('2026-12-16T19:00:00Z') }, cal);
    expect(next).toMatchObject({ dow: 'Wed', day: '16', title: 'Numbers on the 5th', calendar: cal });
    expect(next!.when).toMatch(/\d{1,2}:00 [AP]M/);
  });

  it('is nothing when there is no upcoming build', () => {
    expect(nextBuildOf(null, [])).toBeNull();
    expect(nextBuildOf(undefined, [])).toBeNull();
  });
});

describe('short times in rows (D-295)', () => {
  const rel = (publishedAt: number) => noticeGroups([notice({ publishedAt })], NOW)[0]!.rows[0]!;

  it('reads now, minutes, hours, Yesterday, then the date', () => {
    expect(rel(NOW - 20_000).rel).toBe('now');
    expect(rel(NOW - 5 * 60_000).rel).toBe('5m ago');
    expect(rel(NOW - 2 * HOUR).rel).toBe('2h ago');
    expect(rel(NOW - 20 * HOUR).rel).toBe('Yesterday');
    expect(rel(Date.parse('2026-12-01T16:00:00Z')).rel).toBe('Dec 1');
  });

  it('keeps the full date and both clocks for the tooltip and the open row', () => {
    expect(rel(Date.parse('2026-12-01T16:00:00Z')).abs).toMatch(/^Tue, Dec 1 · /);
    expect(rel(NOW - 5 * 60_000).abs).toMatch(/^Thu, Dec 10 · /);
  });
});

describe('what a notice is about (D-295)', () => {
  it('is read from where the button goes', () => {
    expect(noticeKind({ ctaHref: null })).toBe('note');
    expect(noticeKind({ ctaHref: '/learn/account' })).toBe('note');
    expect(noticeKind({ ctaHref: '/learn/week/3' })).toBe('note');
    expect(noticeKind({ ctaHref: '/learn/week/3?replay=s3' })).toBe('replay');
    expect(noticeKind({ ctaHref: 'https://learn.example.com/learn/week/3?replay=s3' })).toBe('replay');
    expect(noticeKind({ ctaHref: '/learn/schedule' })).toBe('live');
    expect(noticeKind({ ctaHref: '/learn/schedule/' })).toBe('live');
    expect(noticeKind({ ctaHref: '/learn/join/s4' })).toBe('live');
    expect(noticeKind({ ctaHref: 'http://[' })).toBe('note');
  });

  it('the program’s tile draws the replay mark on a replay notice; a person keeps their initials', () => {
    expect(noticeAvatar('Amplified AI Accelerator')).toEqual({ kind: 'system', icon: 'radio' });
    expect(noticeAvatar('Amplified AI Accelerator', 'live')).toEqual({ kind: 'system', icon: 'radio' });
    expect(noticeAvatar('Amplified AI Accelerator', 'replay')).toEqual({ kind: 'system', icon: 'video' });
    expect(noticeAvatar('Connor Leiva', 'replay')).toEqual({ kind: 'person', initials: 'CL' });
    const [row] = noticeGroups([notice({ senderName: 'Amplified AI Accelerator', ctaLabel: 'Watch Replay', ctaHref: '/learn/week/3?replay=s3' })], NOW)[0]!.rows;
    expect(row!.avatar).toEqual({ kind: 'system', icon: 'video' });
    expect(row!.event).toBeNull();
  });
});

describe('a live build reminder’s date tile (D-295)', () => {
  const sessions = [
    { id: 'oh1', kind: 'office_hours', title: 'Office Hours', start: Date.parse('2026-12-11T19:00:00Z') },
    { id: 's4', kind: 'build', title: 'Build Four', start: Date.parse('2026-12-23T19:00:00Z') },
    { id: 's3', kind: 'build', title: 'Build Three', start: Date.parse('2026-12-16T19:00:00Z') },
    { id: 's2', kind: 'build', title: 'Build Two', start: Date.parse('2026-12-09T19:00:00Z') },
  ];
  const live = { ctaLabel: 'Open Schedule', ctaHref: '/learn/schedule' };

  it('is the first live build after the notice was sent', () => {
    expect(noticeEvent(notice(live), sessions)).toEqual({ dow: 'Wed', day: '16', title: 'Build Three', when: expect.stringMatching(/^\d+:00 PM/) });
    expect(noticeEvent(notice({ ...live, publishedAt: Date.parse('2026-12-08T19:00:00Z') }), sessions)!.title).toBe('Build Two');
  });

  it('is the session a join link names', () => {
    expect(noticeEvent(notice({ ctaLabel: 'Join', ctaHref: '/learn/join/s4' }), sessions)!.title).toBe('Build Four');
    expect(noticeEvent(notice({ ctaLabel: 'Join', ctaHref: '/learn/join/gone' }), sessions)).toBeNull();
  });

  it('is nothing for any other notice, or with no sessions', () => {
    expect(noticeEvent(notice({ ctaLabel: 'Add My Number', ctaHref: '/learn/account' }), sessions)).toBeNull();
    expect(noticeEvent(notice({ ctaLabel: 'Watch Replay', ctaHref: '/learn/week/3?replay=s3' }), sessions)).toBeNull();
    expect(noticeEvent(notice({}), sessions)).toBeNull();
    expect(noticeEvent(notice(live), [])).toBeNull();
    expect(noticeEvent(notice({ ...live, publishedAt: Date.parse('2026-12-24T19:00:00Z') }), sessions)).toBeNull();
  });

  it('rides on the row', () => {
    const [row] = noticeGroups([notice(live)], NOW, sessions)[0]!.rows;
    expect(row!.event!.title).toBe('Build Three');
    expect(noticeGroups([notice(live)], NOW)[0]!.rows[0]!.event).toBeNull();
  });
});
