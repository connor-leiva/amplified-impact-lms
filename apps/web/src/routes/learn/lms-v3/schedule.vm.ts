// D-227: the v3 Schedule's props (`SchedulePage`'s `schedule`), from today's `scheduleVM`, the learner's week rows
// and the course's sessions (IMPLEMENTATION-SPEC.md §7.2). Pure. The groups, their order, the breaks and every word
// of a session come from the same view-model today's page draws; what v3 adds is each row's status (B-08), each
// session line's state (B-37) and the hero's modes (B-07).
import { fmt } from '@ai/core';
import type { Learner } from '@ai/core';
import { duration, progressOnModule, sessionPhase } from '@ai/core/learner';
import { replayWait } from '@ai/core/week-status';
import type { CourseSession } from '../../course/Course.vm';
import { sessionReplaySource } from '../../../components/replay/source';
import type { ReplaySource } from '../../../components/replay/source';
import { LABELS, dateTile, statusWords, weekStatusOf } from '../learn.vm';
import type { WeekRow, WeekStatusText } from '../learn.vm';
import { SCHEDULE, typeOf } from '../Schedule.vm';
import type { ScheduleVM, WeekItemVM } from '../Schedule.vm';
import { learnSchedule, learnWeek } from '../routes';
import { JOIN_BEFORE_MIN, calendarOf, learnJoin, nextSessionOf } from './shell.vm';
import type { ScheduleNext, ScheduleProps, ScheduleSession, ScheduleWeekRow, StatusBadge } from './types';
import type { SessionState } from './session';

/** The mockup's words for the Schedule that today's view-model doesn't hold. */
export const SCHEDULE_V3 = {
  liveBuild: 'Live build',
  officeHours: 'Office hours',
  due: 'Due',
  openWeek: (n: number): string => `Open Week ${n}`,
} as const;

/**
 * A session's line state (B-37): its day until it starts, then Live now, then its replay, or Session ended. D-257 (Q-B6,
 * Connor Nov 25: "show office hours replays as v3's Watch replay"): an office hour with its replay posted shows Watch
 * replay too; one without a replay is Session ended, and only a live build waits on Replay processing. D-277: Watch
 * replay opens the replay drawer, so it needs a recording this learner can open (`replayUrl`, which their snapshot
 * carries only once it is published to them). A ready replay without one reads as no replay yet, never a link back to
 * the page it sits on. D-286: Replay processing lasts 48 hours (`replayWait`), then Replay not available yet.
 */
export function lineState(s: CourseSession, now: number): SessionState {
  const phase = sessionPhase(s, now);
  if (phase === 'live') return 'live';
  if (phase === 'ready') return 'join';
  if (phase === 'upcoming') return 'wait';
  if (phase === 'replay' && sessionReplaySource(s.replayUrl)) return 'replay';
  // D-286: a live build waits on Replay processing for 48 hours after it ends, then reads Replay not available yet.
  return typeOf(s) === 'live_build' ? replayWait(s, now) : 'ended';
}

/** D-286: a line state that means the session is over. */
export const isPastState = (state: SessionState): boolean => state === 'replay' || state === 'processing' || state === 'ended' || state === 'unavailable';

/** D-277: the query that opens the replay drawer on the week page and the Schedule, and deep-links to it. */
export const REPLAY_PARAM = 'replay';

/** D-277: a page's address with the replay drawer open on one session: `/learn/week/1?replay=dec26-s1`. */
export const replayHrefOf = (page: string, sessionId: string): string =>
  `${page}${page.includes('?') ? '&' : '?'}${REPLAY_PARAM}=${encodeURIComponent(sessionId)}`;

/** D-277: what the replay drawer shows for one session: its words, and what plays (a manifest or file) or opens (a page). */
export interface ReplayTarget {
  id: string;
  week: number;
  title: string;
  /** "Live build" or "Office hours", as the Schedule's hero says it. */
  kind: string;
  /** Its day and clock, the viewer's zone first (`fmt.when`). */
  when: string;
  source: NonNullable<ReplaySource>;
}

/**
 * D-277: the session the drawer opens for `?replay=<id>`: one of the learner's own sessions whose line is Watch replay
 * (`lineState`: over, its replay ready, and a link their snapshot carries). Null for anything else (an unknown id,
 * another cohort's, a replay still processing or not published to them), so a deep link never opens an empty drawer.
 */
export function replayTargetOf(sessions: readonly CourseSession[], id: string | null | undefined, now: number): ReplayTarget | null {
  if (!id) return null;
  const s = sessions.find((x) => x.id === id);
  if (!s || lineState(s, now) !== 'replay') return null;
  const source = sessionReplaySource(s.replayUrl);
  if (!source) return null;
  return {
    id: s.id,
    week: s.week,
    title: s.title?.trim() || SCHEDULE.type[typeOf(s)],
    kind: s.kind === 'build' ? SCHEDULE_V3.liveBuild : SCHEDULE_V3.officeHours,
    when: fmt.when(s.start),
    source,
  };
}

/**
 * The gap rule for the Schedule (IMPLEMENTATION-SPEC.md §4.D, C-13): v3 draws only when no row needs a piece the
 * mockup doesn't have: a Join inside a row for a session that isn't the hero's. With no session left there is no hero
 * to draw either. Otherwise the whole Schedule is today's page. D-257 (Connor, Nov 25): "attended live" is left off v3's
 * rows (Q-B5), and an office hour's posted recording is v3's Watch replay (Q-B6, `lineState`), so neither keeps
 * today's page any more.
 */
export function v3ScheduleDraws(vm: ScheduleVM, sessions: readonly CourseSession[], now: number): boolean {
  if (vm.view !== 'weeks') return false;
  const next = nextSessionOf(sessions, now);
  if (!next) return false;
  for (const g of vm.weeks.groups)
    for (const it of g.items) {
      if (it.kind !== 'week') continue;
      if (it.join && it.join.sessionId !== next.s.id) return false;
    }
  return true;
}

/** The hero: the next session (the top bar's), with its tile, words and the second button (B-07). */
export function scheduleNext(
  sessions: readonly CourseSession[],
  now: number,
  saveIcs: (s: CourseSession) => void,
): ScheduleNext | null {
  const next = nextSessionOf(sessions, now);
  if (!next) return null;
  const { s, mode } = next;
  const tile = dateTile(s.start);
  const build = s.kind === 'build';
  return {
    week: s.week,
    kind: build ? SCHEDULE_V3.liveBuild : SCHEDULE_V3.officeHours,
    title: s.title,
    day: tile.dw,
    date: tile.dd,
    when: fmt.when(s.start),
    length: duration(s.mins),
    where: LABELS.zoom,
    start: new Date(s.start).toISOString(),
    minutes: s.mins,
    joinBefore: JOIN_BEFORE_MIN,
    joinHref: learnJoin(s.id),
    weekHref: learnWeek(s.week),
    cta: build ? SCHEDULE.seeBuild : SCHEDULE_V3.openWeek(s.week),
    calendar: calendarOf(s, () => saveIcs(s)),
    mode,
  };
}

/** D-286: a status's icon in the v3 sprite (it has no alert or play: a flag and the video camera stand in). */
const V3_ICON: Record<NonNullable<WeekStatusText['icon']>, string> = { check: 'check', alert: 'flag', lock: 'lock', play: 'video', clock: 'clock' };

/** D-286: a week's status as the v3 badge draws it. */
export const badgeOf = (t: WeekStatusText): StatusBadge => ({ kind: t.kind, label: t.label, ...(t.icon ? { icon: V3_ICON[t.icon] } : {}) });

/** A week's row (B-08): its date tile (Week 0's is its due day), the outcome, its sessions, and its status. */
function weekRow(
  it: WeekItemVM,
  r: WeekRow | undefined,
  own: readonly CourseSession[],
  all: readonly CourseSession[],
  me: Learner | null,
  heroId: string | null,
  now: number,
  saveIcs: (s: CourseSession) => void,
): ScheduleWeekRow {
  const anchor = own.find((s) => typeOf(s) === 'live_build') ?? own[0];
  const due = r?.module?.dueAt;
  const tile: [string, string] = anchor
    ? [dateTile(anchor.start).dw, dateTile(anchor.start).dd]
    : due
      ? [SCHEDULE_V3.due, dateTile(due).dd]
      : [it.tile.dw, it.tile.dd];
  const sessions: ScheduleSession[] = own.length
    ? own.map((s) => {
        const state = lineState(s, now);
        // The hero used to be the only session with Zoom, the join line and Add to calendar. Every
        // scheduled session gets that same treatment while it can still be joined: office hours and
        // goal-planning as well as live builds. A past session keeps its replay or ended line.
        const waiting = state === 'wait';
        const open = state === 'join' || state === 'live';
        // D-286: a past session keeps its day and clock on its line.
        const past = isPastState(state);
        return {
          icon: s.kind === 'build' ? 'radio' : 'users',
          title: s.title?.trim() || SCHEDULE.type[typeOf(s)],
          // D-273: every session has a start, so every line carries the clock. The hero used to be the only
          // live build with a time, and office hours kept the day, which hid Wednesday builds after the next
          // one and every Thursday office hour.
          when: fmt.when(s.start),
          id: s.id,
          state,
          ...(past ? { past } : {}),
          // D-277: Watch replay opens the replay drawer on this page, never the week's page.
          ...(state === 'replay' ? { replayHref: replayHrefOf(learnSchedule(), s.id) } : {}),
          ...(waiting || open ? { where: LABELS.zoom } : {}),
          ...(waiting ? { joinNote: `Join opens ${JOIN_BEFORE_MIN} minutes before.`, calendar: calendarOf(s, () => saveIcs(s)) } : {}),
          ...(open ? { joinHref: learnJoin(s.id) } : {}),
        };
      })
    : it.lines.map((l) => ({ icon: l.key === 'due' ? 'clock' : 'users', title: l.text }));
  const locked = r?.state === 'locked';
  const deployed = !!r && !locked && !!progressOnModule(me, r.moduleId)?.deployedAt;
  const done = r && !locked ? r.done : 0;
  // D-286: the badge reads time as well as progress (`weekStatus`): a week whose sessions are over is never Upcoming.
  const st = r ? weekStatusOf({ ...r, deployed }, all, now, heroId) : null;
  return {
    week: it.week,
    title: r?.title ?? it.title,
    href: it.href,
    tile,
    outcome: r?.outcome ?? it.line,
    sessions,
    status: deployed ? 'done' : done > 0 ? 'progress' : 'idle',
    ...(r && !locked ? { done: r.done, total: r.total } : {}),
    next: st?.kind === 'next',
    live: st?.kind === 'live',
    ...(locked ? { locked: true } : {}),
    ...(st ? { badge: badgeOf(statusWords(st)) } : {}),
  };
}

export interface ScheduleInput {
  vm: ScheduleVM;
  rows: readonly WeekRow[];
  sessions: readonly CourseSession[];
  me: Learner | null;
  now: number;
  saveIcs: (s: CourseSession) => void;
}

/** `SchedulePage`'s `schedule`, or null when v3 doesn't draw this Schedule (the gap rule). */
export function scheduleProps(x: ScheduleInput): (ScheduleProps & { next: ScheduleNext }) | null {
  if (!v3ScheduleDraws(x.vm, x.sessions, x.now)) return null;
  const next = scheduleNext(x.sessions, x.now, x.saveIcs);
  if (!next) return null;
  const heroId = nextSessionOf(x.sessions, x.now)?.s.id ?? null;
  const byWeek = new Map<number, CourseSession[]>();
  for (const s of [...x.sessions].sort((a, b) => a.start - b.start))
    byWeek.set(s.week, [...(byWeek.get(s.week) ?? []), s]);
  return {
    sub: x.vm.lede ?? '',
    title: x.vm.weeks.heading,
    calendarHref: learnSchedule('calendar'),
    calendarAllHref: x.vm.addAll?.href ?? '',
    next,
    groups: x.vm.weeks.groups.map((g) => ({
      label: g.label,
      ...(g.meta ? { note: g.meta } : {}),
      rows: g.items.map((it) =>
        it.kind === 'break'
          ? { break: it.title, text: it.line }
          : weekRow(
              it,
              x.rows.find((r) => r.week === it.week),
              byWeek.get(it.week) ?? [],
              x.sessions,
              x.me,
              heroId,
              x.now,
              x.saveIcs,
            ),
      ),
    })),
  };
}
