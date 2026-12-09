// D-294: what the learner notifications drawer prints, worked out from the same `LearnerNotice` rows the bell
// already reads (D-293). Pure: the screen renders these and nothing else decides a word or a group.
import { fmt } from '@ai/core';
import type { LearnerNotice } from '@ai/core';

/** The bell's badge: 1 to 9, then "9+". Nothing when nothing is unread. */
export const bellBadge = (unread: number): string | null => (unread <= 0 ? null : unread > 9 ? '9+' : String(unread));

/** The bell's spoken name. The count is said in full, past nine as well. */
export const bellLabel = (unread: number): string => (unread > 0 ? `Notifications, ${unread} unread` : 'Notifications, no unread');

/** The header chip. Nothing when nothing is unread. */
export const unreadChip = (unread: number): string | null => (unread > 0 ? `${unread} Unread` : null);

/**
 * Senders that are the program, not a person. They draw the brand tile; anyone else draws their initials.
 * The stored row has only a sender name (D-293), so the name decides.
 */
const SYSTEM_SENDERS = new Set(['amplified ai accelerator', 'amplified impact', 'amplified ai', 'ai academy']);

export type NoticeAvatar = { kind: 'person'; initials: string } | { kind: 'system' };

export function noticeAvatar(senderName: string): NoticeAvatar {
  const name = senderName.trim();
  if (SYSTEM_SENDERS.has(name.toLowerCase())) return { kind: 'system' };
  return { kind: 'person', initials: fmt.initials(name) };
}

export interface NoticeRow {
  id: string;
  sender: string;
  avatar: NoticeAvatar;
  title: string;
  body: string;
  unread: boolean;
  /** "2 hours ago", "Yesterday": `fmt.ago`. */
  rel: string;
  /** "Thu, Dec 10 · 11:00 AM MT / 12:00 PM CT": `fmt.when`, the tooltip and the open row's line. */
  abs: string;
  iso: string;
  cta: { label: string; href: string } | null;
}

export interface NoticeGroup {
  label: 'Today' | 'Earlier';
  rows: NoticeRow[];
}

export function noticeRow(n: LearnerNotice, now: number): NoticeRow {
  return {
    id: n.id,
    sender: n.senderName,
    avatar: noticeAvatar(n.senderName),
    title: n.title,
    body: n.body,
    unread: !n.read,
    rel: fmt.ago(n.publishedAt, now),
    abs: fmt.when(n.publishedAt),
    iso: new Date(n.publishedAt).toISOString(),
    cta: n.ctaLabel && n.ctaHref ? { label: n.ctaLabel, href: n.ctaHref } : null,
  };
}

/**
 * Rows by day, newest first, as the list arrives. Never by read state, so a row does not move when it is read.
 * A group with no rows is left out.
 */
export function noticeGroups(list: readonly LearnerNotice[], now: number): NoticeGroup[] {
  const today = fmt.day(now);
  const groups: NoticeGroup[] = [
    { label: 'Today', rows: [] },
    { label: 'Earlier', rows: [] },
  ];
  for (const n of list) groups[fmt.day(n.publishedAt) === today ? 0 : 1]!.rows.push(noticeRow(n, now));
  return groups.filter((g) => g.rows.length > 0);
}

/** The empty state's next live build, from a session the shell already has. */
export interface NextBuild {
  dow: string;
  day: string;
  title: string;
  when: string;
  calendar: { icon: string; label: string; href: string; onClick?: () => void }[];
}

export function nextBuildOf(
  session: { title: string; start: number } | null | undefined,
  calendar: NextBuild['calendar'],
): NextBuild | null {
  if (!session) return null;
  return {
    dow: fmt.weekdayShort(session.start),
    day: fmt.date(session.start).replace(/^\D+/, ''),
    title: session.title,
    when: fmt.time(session.start),
    calendar,
  };
}
