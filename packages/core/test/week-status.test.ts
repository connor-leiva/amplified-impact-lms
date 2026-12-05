import { describe, expect, it } from 'vitest';
import { REPLAY_PROCESSING_MS, replayWait, sessionOver, weekOverdue, weekStatus } from '../src/week-status';
import type { WeekStatusInput, WeekStatusSession } from '../src/week-status';

// D-286: every state a week can be in, at the December cohort's real times.
const MT = (s: string) => Date.parse(`${s}-07:00`);


const build1: WeekStatusSession = { id: 'dec26-s1', start: MT('2026-12-02T12:00'), mins: 90 };
const oh1: WeekStatusSession = { id: 'dec26-oh1', start: MT('2026-12-03T12:00'), mins: 60 };
const build2: WeekStatusSession = { id: 'dec26-s2', start: MT('2026-12-09T12:00'), mins: 90 };
const oh2: WeekStatusSession = { id: 'dec26-oh2', start: MT('2026-12-10T12:00'), mins: 60 };
const DUE0 = MT('2026-11-30T12:00');
const FRI = Date.parse('2026-12-04T22:55:00-06:00');

const base = (over: Partial<WeekStatusInput>): WeekStatusInput => ({
  locked: false,
  deployed: false,
  done: 0,
  total: 6,
  sessions: [],
  nextSessionId: null,
  dueAt: null,
  now: FRI,
  ...over,
});

describe('weekStatus (D-286)', () => {
  it('Week 0, past its due date with nothing done: Overdue, with the due date', () => {
    expect(weekStatus(base({ total: 8, dueAt: DUE0 }))).toEqual({ kind: 'overdue', dueAt: DUE0, done: 0, total: 8 });
  });

  it('Week 0 before its due date: Upcoming; in progress after it: still Overdue (not done)', () => {
    expect(weekStatus(base({ total: 8, dueAt: DUE0, now: MT('2026-11-29T12:00') })).kind).toBe('upcoming');
    expect(weekStatus(base({ total: 8, done: 3, dueAt: DUE0 })).kind).toBe('overdue');
  });

  it('a week with every step done, or deployed, is never Overdue', () => {
    expect(weekStatus(base({ total: 8, done: 8, dueAt: DUE0 })).kind).toBe('progress');
    expect(weekStatus(base({ total: 8, done: 2, deployed: true, dueAt: DUE0 })).kind).toBe('deployed');
    expect(weekOverdue(base({ total: 8, done: 8, dueAt: DUE0 }))).toBe(false);
  });

  it('the due moment itself is not yet overdue', () => {
    expect(weekOverdue(base({ dueAt: DUE0, now: DUE0 }))).toBe(false);
    expect(weekOverdue(base({ dueAt: DUE0, now: DUE0 + 1 }))).toBe(true);
  });

  it('Week 1 on Friday night, both sessions over, replay published to this learner: Replay available', () => {
    const sessions = [
      { ...build1, replay: 'ready' as const, replayOpen: true },
      { ...oh1, replay: 'ready' as const, replayOpen: true },
    ];
    expect(weekStatus(base({ sessions, nextSessionId: build2.id })).kind).toBe('replay');
  });

  it('Week 1 over with no replay yet (or one this learner cannot open): Build ended', () => {
    expect(weekStatus(base({ sessions: [build1, oh1], nextSessionId: build2.id })).kind).toBe('ended');
    expect(weekStatus(base({ sessions: [{ ...build1, replay: 'ready' }, oh1], nextSessionId: build2.id })).kind).toBe('ended');
  });

  it('Week 2 holds the next session: Next', () => {
    expect(weekStatus(base({ sessions: [build2, oh2], nextSessionId: build2.id })).kind).toBe('next');
  });

  it('only the week of the next session is Next; a later future week is Upcoming', () => {
    const build3 = { id: 'dec26-s3', start: MT('2026-12-16T12:00'), mins: 90 };
    expect(weekStatus(base({ sessions: [build3], nextSessionId: build2.id })).kind).toBe('upcoming');
  });

  it('Live now while a session runs (Wed, Dec 9, 12:30 PM MT), whatever the progress', () => {
    const now = MT('2026-12-09T12:30');
    expect(weekStatus(base({ sessions: [build2, oh2], nextSessionId: build2.id, now })).kind).toBe('live');
    expect(weekStatus(base({ sessions: [build2, oh2], done: 2, nextSessionId: build2.id, now })).kind).toBe('live');
    // Go Live before the start counts as live.
    expect(weekStatus(base({ sessions: [{ ...build2, live: true }], now: MT('2026-12-09T11:50') })).kind).toBe('live');
  });

  it('after the build (Thu, Dec 10, 3 PM MT): Week 2 is ended with office hours over too, or Next while office hours are ahead', () => {
    expect(weekStatus(base({ sessions: [build2, oh2], nextSessionId: 'dec26-s3', now: MT('2026-12-10T15:00') })).kind).toBe('ended');
    expect(weekStatus(base({ sessions: [build2, oh2], nextSessionId: oh2.id, now: MT('2026-12-10T09:00') })).kind).toBe('next');
  });

  it('End Session reads as over at once, before the scheduled end', () => {
    const ended = { ...build2, replay: 'processing' as const };
    expect(sessionOver(ended, MT('2026-12-09T12:40'))).toBe(true);
    expect(weekStatus(base({ sessions: [ended], nextSessionId: 'dec26-s3', now: MT('2026-12-09T12:40') })).kind).toBe('ended');
  });

  it('a locked week shows its lock and opening date, never Upcoming, even when it holds the next session', () => {
    expect(weekStatus(base({ locked: true, opensAt: build2.start, sessions: [build2], nextSessionId: build2.id }))).toEqual({ kind: 'locked', opensAt: build2.start });
    expect(weekStatus(base({ locked: true }))).toEqual({ kind: 'locked', opensAt: null });
  });

  it('progress shows the bar; Deployed wins over everything', () => {
    expect(weekStatus(base({ done: 2, sessions: [build2], nextSessionId: build2.id }))).toEqual({ kind: 'progress', done: 2, total: 6 });
    expect(weekStatus(base({ deployed: true, done: 6, sessions: [build2], now: MT('2026-12-09T12:30') })).kind).toBe('deployed');
  });

  it('a future week with no sessions and no due date is Upcoming', () => {
    expect(weekStatus(base({})).kind).toBe('upcoming');
  });
});

describe('the replay window (D-286)', () => {
  const end = build1.start + build1.mins * 60_000;
  it('Replay processing for 48 hours after the session ends, then Replay not available yet', () => {
    expect(replayWait(build1, end + 1)).toBe('processing');
    expect(replayWait(build1, end + REPLAY_PROCESSING_MS - 1)).toBe('processing');
    expect(replayWait(build1, end + REPLAY_PROCESSING_MS)).toBe('unavailable');
    expect(replayWait(build1, FRI)).toBe('unavailable');
  });
});
