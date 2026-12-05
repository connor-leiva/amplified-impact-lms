// D-286: a week's status for the learner, from time as well as progress. Pure: no React, no clock, no words.
//
// Before D-286 every learner surface read a week's status off progress alone (`weekState`: locked, not started, in
// progress, built). A week whose sessions were over and whose steps were untouched read "Upcoming" on the Schedule
// and "Not started" on Home, and Week 0, past its due date, read the same as a week still to come. This file decides
// one status per week from the learner's progress, the week's own sessions, its due date, its opening date and the
// calendar's next session, and every surface (Schedule rows, Home cards, the week page's badge, the sidebar, and the
// same on a phone) draws it. The words are the web app's (`WEEK_STATUS` in `learn.vm.ts`).
//
// THE ORDER, first match wins (Connor, Dec 4, 2026):
//   1. deployed   the learner marked the week deployed.
//   2. live       one of the week's sessions is live now.
//   3. locked     the week hasn't opened for this learner: a lock and its opening date, never "Upcoming".
//   4. overdue    its due date has passed and the week isn't done (every step done, or deployed).
//   5. progress   at least one step done: the progress bar.
//   6. next       the week holds the calendar's next session (the top bar's, `nextSessionOf`).
//   7. replay     every session of the week is over and one of them has a replay this learner can open.
//   8. ended      every session of the week is over, no replay yet.
//   9. upcoming   anything else: a future, unlocked week that isn't next.

import { learnerSessionState } from './learner';
import type { SessionTiming } from './sessions';

export type WeekStatusKind = 'deployed' | 'live' | 'locked' | 'overdue' | 'progress' | 'next' | 'replay' | 'ended' | 'upcoming';

export interface WeekStatus {
  kind: WeekStatusKind;
  /** Steps done and in all, for an open week (absent on a locked one). */
  done?: number;
  total?: number;
  /** `overdue`: the due date that passed. */
  dueAt?: number;
  /** `locked`: when it opens, or null when no date is set. */
  opensAt?: number | null;
}

/** A session as `weekStatus` reads it: its times and the Console's state, and whether this learner can open its replay. */
export type WeekStatusSession = SessionTiming & { id: string; replayOpen?: boolean };

export interface WeekStatusInput {
  locked: boolean;
  opensAt?: number | null;
  /** The learner marked the week deployed (`Progress.deployedAt`). */
  deployed: boolean;
  done: number;
  total: number;
  /** The week's own sessions. */
  sessions: readonly WeekStatusSession[];
  /** The calendar's next session (`nextSessionOf`), or null. */
  nextSessionId: string | null;
  /** The week's due date (`AIEmployee.dueAt`), or null. */
  dueAt?: number | null;
  now: number;
}

/** Whether a session is over: ended by its times or by End Session. */
export const sessionOver = (s: SessionTiming, now: number): boolean => {
  const st = learnerSessionState(s, now);
  return st === 'processing' || st === 'replay';
};

/** Whether a week is done for the due date's sake: every step done, or marked deployed. */
export const weekDone = (x: Pick<WeekStatusInput, 'deployed' | 'done' | 'total'>): boolean => x.deployed || (x.total > 0 && x.done >= x.total);

/** Whether a week is past its due date and not done. */
export const weekOverdue = (x: Pick<WeekStatusInput, 'deployed' | 'done' | 'total' | 'dueAt' | 'now' | 'locked'>): boolean =>
  !x.locked && x.dueAt != null && x.now > x.dueAt && !weekDone(x);

export function weekStatus(x: WeekStatusInput): WeekStatus {
  const counts = x.locked ? {} : { done: x.done, total: x.total };
  if (!x.locked && x.deployed) return { kind: 'deployed', ...counts };
  if (x.sessions.some((s) => learnerSessionState(s, x.now) === 'live')) return { kind: 'live', ...counts };
  if (x.locked) return { kind: 'locked', opensAt: x.opensAt ?? null };
  if (weekOverdue(x)) return { kind: 'overdue', dueAt: x.dueAt!, ...counts };
  if (x.done > 0) return { kind: 'progress', ...counts };
  if (x.nextSessionId !== null && x.sessions.some((s) => s.id === x.nextSessionId)) return { kind: 'next', ...counts };
  if (x.sessions.length && x.sessions.every((s) => sessionOver(s, x.now)))
    return { kind: x.sessions.some((s) => s.replayOpen && learnerSessionState(s, x.now) === 'replay') ? 'replay' : 'ended', ...counts };
  return { kind: 'upcoming', ...counts };
}

// --- the replay window (D-286) ---------------------------------------------------------------------

/** How long after a live build ends "Replay processing" may show. After it: "Replay not available yet". */
export const REPLAY_PROCESSING_MS = 48 * 3600_000;

/**
 * A past live build with no replay this learner can open: still processing (within 48 hours of its end, by its
 * times; End Session doesn't move the end any more, D-286), or not available yet after that.
 */
export const replayWait = (s: Pick<SessionTiming, 'start' | 'mins'>, now: number): 'processing' | 'unavailable' =>
  now - (s.start + s.mins * 60_000) < REPLAY_PROCESSING_MS ? 'processing' : 'unavailable';
