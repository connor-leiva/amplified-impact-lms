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

/**
 * D-295: what a notice is about, read from where its button goes. The stored row has no kind (D-293) and this adds
 * none: a link that opens a replay (`?replay=`, D-277) is a replay notice, a link to the schedule or to a session's
 * join page is a live build reminder, and anything else is a plain note.
 */
export type NoticeKind = 'note' | 'live' | 'replay';

const linkOf = (href: string | null | undefined): URL | null => {
  if (!href) return null;
  try {
    return new URL(href, 'https://learn.invalid');
  } catch {
    return null;
  }
};

const JOIN = /^\/learn\/join\/([^/]+)\/?$/;

export function noticeKind(n: Pick<LearnerNotice, 'ctaHref'>): NoticeKind {
  const url = linkOf(n.ctaHref);
  if (!url) return 'note';
  if (url.searchParams.has('replay')) return 'replay';
  const path = url.pathname.replace(/\/$/, '');
  return path === '/learn/schedule' || JOIN.test(path) ? 'live' : 'note';
}

/** The program's tile draws the live mark, or the replay mark on a replay notice. A person always draws initials. */
export type NoticeAvatar = { kind: 'person'; initials: string } | { kind: 'system'; icon: 'radio' | 'video' };

export function noticeAvatar(senderName: string, kind: NoticeKind = 'note'): NoticeAvatar {
  const name = senderName.trim();
  if (SYSTEM_SENDERS.has(name.toLowerCase())) return { kind: 'system', icon: kind === 'replay' ? 'video' : 'radio' };
  return { kind: 'person', initials: fmt.initials(name) };
}

/** A session as the shell already holds it: only what the reminder's tile reads. */
export interface NoticeSession {
  id: string;
  kind: string;
  title: string;
  start: number;
}

/** The date tile inside an opened live build reminder: the same tile as the empty state's next live build. */
export interface NoticeEvent {
  dow: string;
  day: string;
  title: string;
  when: string;
}

const eventOf = (s: { title: string; start: number }): NoticeEvent => ({
  dow: fmt.weekdayShort(s.start),
  day: fmt.date(s.start).replace(/^\D+/, ''),
  title: s.title,
  when: fmt.time(s.start),
});

/**
 * The live build a reminder is about: the session its join link names, or else the first live build that starts
 * after the notice was sent. Nothing for any other notice, or when the shell has no such session.
 */
export function noticeEvent(n: Pick<LearnerNotice, 'ctaHref' | 'publishedAt'>, sessions: readonly NoticeSession[]): NoticeEvent | null {
  if (noticeKind(n) !== 'live') return null;
  const joined = JOIN.exec(linkOf(n.ctaHref)?.pathname ?? '')?.[1];
  const session = joined
    ? sessions.find((s) => s.id === decodeURIComponent(joined))
    : sessions
        .filter((s) => s.kind === 'build' && s.start > n.publishedAt)
        .sort((a, b) => a.start - b.start)[0];
  return session ? eventOf(session) : null;
}

export interface NoticeRow {
  id: string;
  sender: string;
  avatar: NoticeAvatar;
  title: string;
  body: string;
  unread: boolean;
  /** "now", "5m ago", "2h ago", "Yesterday", then "Dec 1": `fmt.agoShort` (D-295). */
  rel: string;
  /** "Thu, Dec 10 · 11:00 AM MT / 12:00 PM CT": `fmt.when`, the tooltip and the open row's line. */
  abs: string;
  iso: string;
  cta: { label: string; href: string } | null;
  /** A live build reminder's date tile, drawn when the row is open (D-295). */
  event: NoticeEvent | null;
}

export interface NoticeGroup {
  label: 'Today' | 'Earlier';
  rows: NoticeRow[];
}

export function noticeRow(n: LearnerNotice, now: number, sessions: readonly NoticeSession[] = []): NoticeRow {
  return {
    id: n.id,
    sender: n.senderName,
    avatar: noticeAvatar(n.senderName, noticeKind(n)),
    title: n.title,
    body: n.body,
    unread: !n.read,
    rel: fmt.agoShort(n.publishedAt, now),
    abs: fmt.when(n.publishedAt),
    iso: new Date(n.publishedAt).toISOString(),
    cta: n.ctaLabel && n.ctaHref ? { label: n.ctaLabel, href: n.ctaHref } : null,
    event: noticeEvent(n, sessions),
  };
}

/**
 * Rows by day, newest first, as the list arrives. Never by read state, so a row does not move when it is read.
 * A group with no rows is left out.
 */
export function noticeGroups(list: readonly LearnerNotice[], now: number, sessions: readonly NoticeSession[] = []): NoticeGroup[] {
  const today = fmt.day(now);
  const groups: NoticeGroup[] = [
    { label: 'Today', rows: [] },
    { label: 'Earlier', rows: [] },
  ];
  for (const n of list) groups[fmt.day(n.publishedAt) === today ? 0 : 1]!.rows.push(noticeRow(n, now, sessions));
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
  return { ...eventOf(session), calendar };
}
