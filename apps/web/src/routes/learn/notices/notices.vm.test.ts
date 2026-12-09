import { describe, expect, it } from 'vitest';
import type { LearnerNotice } from '@ai/core';
import { bellBadge, bellLabel, nextBuildOf, noticeAvatar, noticeGroups, unreadChip } from './notices.vm';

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
    expect(noticeAvatar('Amplified AI Accelerator')).toEqual({ kind: 'system' });
    expect(noticeAvatar('  amplified impact ')).toEqual({ kind: 'system' });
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
    expect(row!.rel).toBe('2 hours ago');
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
