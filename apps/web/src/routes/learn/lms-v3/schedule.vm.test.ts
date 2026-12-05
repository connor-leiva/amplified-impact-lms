// D-227: the v3 Schedule's props from today's view-model (IMPLEMENTATION-SPEC.md §7.2, B-07, B-08, B-37, C-13).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fmt, setViewerZone } from '@ai/core';
import type { Session } from '@ai/core';
import { learnerOf } from '@ai/core/learner';
import { weekRows } from '../learn.vm';
import { scheduleVM } from '../Schedule.vm';
import { LEARNER_ID, asShell, learnState, prelaunchState, sessionIn } from '../test/fixture';
import type { LearnState } from '../test/fixture';
import type { CourseSession } from '../../course/Course.vm';
import type { ScheduleWeekRow } from './types';
import { REPLAY_PARAM, lineState, replayHrefOf, replayTargetOf, scheduleNext, scheduleProps, v3ScheduleDraws } from './schedule.vm';

beforeEach(() => setViewerZone('America/Chicago'));
afterEach(() => setViewerZone(null));

const B1 = Date.parse('2026-12-02T19:00:00Z');
const MIN = 60_000;
const ZOOM = 'https://us02web.zoom.us/rec/share/week-one-build';

function props(st: LearnState, now = st.now) {
  const me = learnerOf(st.db, LEARNER_ID);
  const rows = weekRows(st.payload, st.db, me);
  const vm = scheduleVM(st.payload, rows, st.db.cohorts[0], 'weeks', now);
  return scheduleProps({ vm, rows, sessions: st.payload.sessions, me, now, saveIcs: () => undefined });
}
const weekRowsOf = (p: NonNullable<ReturnType<typeof props>>): ScheduleWeekRow[] =>
  p.groups.flatMap((g) => g.rows).filter((r): r is ScheduleWeekRow => r.break === undefined);
const session = (over: Partial<CourseSession> = {}): CourseSession => ({
  id: 'b1',
  n: 1,
  kind: 'build',
  week: 1,
  title: 'Map Your Spend Live Build',
  start: B1,
  mins: 90,
  ...over,
});

describe('scheduleProps', () => {
  it('heads the page with the cohort’s line, the heading, the Calendar view and the whole schedule’s file', () => {
    const p = props(prelaunchState())!;
    expect(p.sub).toBe('Wed builds and Thu office hours · 1:00 PM CT');
    expect(p.title).toBe('Nine weeks');
    expect(p.calendarHref).toBe('/learn/schedule?view=calendar');
    expect(p.calendarAllHref).toBe('/calendar/schedule.ics');
  });

  it('the hero is the next session, in the mockup’s words (B-07)', () => {
    const p = props(prelaunchState())!;
    expect(p.next).toMatchObject({
      week: 1,
      kind: 'Live build',
      title: 'Map Your Spend Live Build',
      day: 'Wed',
      date: '2',
      when: fmt.when(B1),
      length: '1 hr 30 min',
      where: 'Zoom',
      start: '2026-12-02T19:00:00.000Z',
      minutes: 90,
      joinBefore: 15,
      joinHref: '/learn/join/dec26-s1',
      weekHref: '/learn/week/1',
      cta: 'See what you’ll build',
      mode: 'wait',
    });
    expect(p.next.calendar.map((c) => c.label)).toEqual(['Calendar file (.ics)', 'Google Calendar', 'Outlook']);
  });

  it('office hours next: its kind and Open Week N', () => {
    const n = scheduleNext(
      [
        session({
          id: 'oh1',
          kind: 'office_hours',
          title: 'Map Your Spend Office Hours',
          start: B1 + 86_400_000,
          mins: 60,
        }),
      ],
      B1,
      () => undefined,
    )!;
    expect(n).toMatchObject({ kind: 'Office hours', cta: 'Open Week 1', length: '1 hr', day: 'Thu', date: '3' });
  });

  it('groups as today’s view-model does, with the break, and Week 0 first with its due tile and its two lines (B-08)', () => {
    const p = props(prelaunchState())!;
    // D-286: Week 0 sits under its due date's month, not a "Now · before the first build" group that goes stale.
    expect(p.groups.map((g) => g.label)).toEqual(['November 2026', 'December 2026', 'January 2027', 'February 2027']);
    expect(p.groups[0]!.note).toBeUndefined();
    const w0 = weekRowsOf(p)[0]!;
    expect(w0).toMatchObject({
      week: 0,
      title: 'Foundations',
      href: '/learn/week/0',
      tile: ['Due', '30'],
      status: 'progress',
      done: 2,
      total: 8,
      next: false,
      live: false,
    });
    expect(w0.sessions.map((s) => [s.icon, s.title])).toEqual([
      ['clock', `Self-paced, due ${fmt.day(Date.parse('2026-11-30T19:00:00Z'))}`],
      ['users', expect.stringMatching(/^Owner about .+ · AI Implementer about .+$/)],
    ]);
    const brk = p.groups.flatMap((g) => g.rows).find((r) => r.break !== undefined);
    expect(brk).toEqual({ break: 'Holiday break', text: expect.any(String) });
  });

  it('a week’s sessions: radio for a build, people otherwise, and every session with its time (D-273)', () => {
    const w1 = weekRowsOf(props(prelaunchState())!).find((r) => r.week === 1)!;
    // D-286: a locked week shows its lock and opening date, even when it holds the next session.
    expect(w1).toMatchObject({ tile: ['Wed', '2'], next: false, status: 'idle', live: false, locked: true });
    expect(w1.badge).toEqual({ kind: 'locked', label: expect.stringMatching(/^Locked until [A-Z][a-z]{2}, [A-Z][a-z]{2} \d+$/), icon: 'lock' });
    expect(w1.sessions[0]).toMatchObject({
      icon: 'radio',
      title: 'Map Your Spend Live Build',
      when: fmt.when(B1),
      state: 'wait',
    });
    // D-277: only a Watch replay line has an address, and it is the replay drawer's, never the week's page.
    expect(w1.sessions[0]).not.toHaveProperty('replayHref');
    expect(w1.sessions[1]).toMatchObject({ icon: 'users', when: fmt.when(Date.parse('2026-12-03T19:00:00Z')) });
  });

  it('deployed: the check (B-08)', () => {
    const st = learnState(
      Date.parse('2026-11-20T21:18:00Z'),
      true,
      { 0: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'] },
      15,
      (d) => {
        const u = d.users.find((x) => x.id === LEARNER_ID)!;
        u.progress['accelerator-week-0']!.deployedAt = 1;
      },
    );
    expect(weekRowsOf(props(st)!)[0]!.status).toBe('done');
  });
});

describe('lineState (B-37)', () => {
  it('its day until it starts, then join, live, and the replay or Session ended', () => {
    expect(lineState(session(), B1 - 60 * MIN)).toBe('wait');
    expect(lineState(session(), B1 - 9 * MIN)).toBe('join');
    expect(lineState(session(), B1 + 12 * MIN)).toBe('live');
    expect(lineState(session(), B1 + 120 * MIN)).toBe('processing');
    expect(lineState(session({ replay: 'ready', replayUrl: ZOOM }), B1 + 120 * MIN)).toBe('replay');
    expect(lineState(session({ kind: 'office_hours' }), B1 + 120 * MIN)).toBe('ended');
    // D-257 (Q-B6): an office hour's posted recording is Watch replay, as a live build's is.
    expect(lineState(session({ kind: 'office_hours', replay: 'ready', replayUrl: ZOOM }), B1 + 120 * MIN)).toBe('replay');
  });
  it('D-277: a ready replay with no link this learner can open is no replay yet, never a link back to the page', () => {
    for (const replayUrl of [undefined, '', '   ', 'javascript:alert(1)']) {
      expect(lineState(session({ replay: 'ready', replayUrl }), B1 + 120 * MIN)).toBe('processing');
      expect(lineState(session({ kind: 'office_hours', replay: 'ready', replayUrl }), B1 + 120 * MIN)).toBe('ended');
    }
  });
});

describe('v3ScheduleDraws (C-13)', () => {
  const vmOf = (st: LearnState, now = st.now) => {
    const rows = weekRows(st.payload, st.db, learnerOf(st.db, LEARNER_ID));
    return scheduleVM(st.payload, rows, st.db.cohorts[0], 'weeks', now);
  };
  it('draws the prelaunch Schedule', () => {
    const st = prelaunchState();
    expect(v3ScheduleDraws(vmOf(st), st.payload.sessions, st.now)).toBe(true);
  });
  it('the Calendar view is today’s', () => {
    const st = prelaunchState();
    const rows = weekRows(st.payload, st.db, learnerOf(st.db, LEARNER_ID));
    expect(
      v3ScheduleDraws(scheduleVM(st.payload, rows, st.db.cohorts[0], 'calendar', st.now), st.payload.sessions, st.now),
    ).toBe(false);
  });
  it('D-257 (Q-B5): “attended live” no longer keeps today’s page; v3 leaves it off its rows', () => {
    const st = asShell(
      learnState(Date.parse('2026-12-03T16:00:00Z'), false, { 0: ['c1'] }, 15, (d) => {
        const s = sessionIn(d, 'dec26-s1');
        s.replay = 'ready';
        s.attended = 12;
      }),
    );
    expect(v3ScheduleDraws(vmOf(st), st.payload.sessions, st.now)).toBe(true);
    expect(JSON.stringify(props(st, st.now))).not.toContain('attended live');
  });
  it('nothing left to come: no hero, today’s page', () => {
    const st = prelaunchState();
    expect(
      v3ScheduleDraws(
        vmOf(st, Date.parse('2027-06-01T00:00:00Z')),
        st.payload.sessions,
        Date.parse('2027-06-01T00:00:00Z'),
      ),
    ).toBe(false);
  });
  it('props are null whenever the rule says no', () => {
    const st = prelaunchState();
    expect(props(st, Date.parse('2027-06-01T00:00:00Z'))).toBeNull();
  });
});

describe('the time on a session line (D-273)', () => {
  it('every waiting session has Zoom, the join line and Add to calendar, including office hours and goal planning', () => {
    const p = props(prelaunchState())!;
    const rows = weekRowsOf(p);
    const w1 = rows.find((r) => r.week === 1)!;
    const office = w1.sessions[1]!;
    expect(office.title).toBe('Map Your Spend Office Hours');
    expect(office).toMatchObject({
      where: 'Zoom',
      joinNote: 'Join opens 15 minutes before.',
      state: 'wait',
    });
    expect(office.calendar?.map((c) => c.label)).toEqual(['Calendar file (.ics)', 'Google Calendar', 'Outlook']);
    expect(decodeURIComponent(office.calendar![1]!.href)).toContain('Week page: https://learn.amplifiedimpact.io/learn/week/1');
    const w2 = rows.find((r) => r.week === 2)!;
    const goal = w2.sessions.find((s) => s.title.includes('Goal-Planning'))!;
    expect(goal.where).toBe('Zoom');
    expect(goal.joinNote).toBe('Join opens 15 minutes before.');
    expect(goal.calendar?.map((c) => c.label)).toEqual(['Calendar file (.ics)', 'Google Calendar', 'Outlook']);
    const friday = w2.sessions.find((s) => s.title === 'Lead Source Review Office Hours')!;
    expect(friday.where).toBe('Zoom');
    expect(decodeURIComponent(friday.calendar![1]!.href)).toContain('/learn/week/2');
  });

  it('office hours that are next carry their clock, as a live build does', () => {
    const st = prelaunchState();
    const after = Date.parse('2026-12-02T21:00:00Z'); // the first build just ended: the office hours are next
    const p = props(st, after)!;
    const w1 = weekRowsOf(p).find((r) => r.week === 1)!;
    expect(w1.sessions[1]!.when).toBe(fmt.when(Date.parse('2026-12-03T19:00:00Z')));
  });
});

describe('D-277: Watch replay opens the replay drawer on the Schedule', () => {
  /** Dec 5: Week 1's build (Dec 2) is over and Week 1 open, so a ready replay is published to the learner. */
  const DEC5 = Date.parse('2026-12-05T17:00:00Z');
  const UPLOAD = '/api/files/course/uploads/2026/12/0f4c2a1e-1111-4222-8333-444455556666.mp4';
  const at = (edit: (s: Session) => void) =>
    asShell(learnState(DEC5, false, { 0: ['c1'] }, 15, (d) => edit(sessionIn(d, 'dec26-s1'))));
  const line = (st: LearnState) => weekRowsOf(props(st)!).find((r) => r.week === 1)!.sessions[0]!;

  it('D-286: Replay processing for 48 hours after the build ends, then Replay not available yet', () => {
    const end = Date.parse('2026-12-02T20:30:00Z');
    const lineAt = (now: number) =>
      weekRowsOf(props(asShell(learnState(now, false, { 0: ['c1'] }, 15, (d) => Object.assign(sessionIn(d, 'dec26-s1'), { replay: 'processing' }))))!).find((r) => r.week === 1)!.sessions[0]!;
    expect(lineAt(end + 3600_000).state).toBe('processing');
    expect(lineAt(end + 47 * 3600_000).state).toBe('processing');
    expect(lineAt(end + 48 * 3600_000).state).toBe('unavailable');
  });

  it('an HLS manifest, an uploaded recording and a file each play in the drawer', () => {
    for (const [url, kind, src] of [
      ['https://stream.example.com/r/week1.m3u8', 'hls', 'https://stream.example.com/r/week1.m3u8'],
      [`https://lms.amplifiedimpact.io${UPLOAD}`, 'file', UPLOAD],
      ['https://cdn.example.com/r/week1.mp4', 'file', 'https://cdn.example.com/r/week1.mp4'],
    ] as const) {
      const st = at((s) => Object.assign(s, { replay: 'ready', replayUrl: url }));
      expect(line(st), url).toMatchObject({ state: 'replay', replayHref: `/learn/schedule?${REPLAY_PARAM}=dec26-s1` });
      expect(replayTargetOf(st.payload.sessions, 'dec26-s1', st.now)).toEqual({
        id: 'dec26-s1',
        week: 1,
        title: 'Map Your Spend Live Build',
        kind: 'Live build',
        when: fmt.when(B1),
        source: { kind, src },
      });
    }
  });

  it('a page on another site (Zoom) opens the drawer’s card, which links out', () => {
    const st = at((s) => Object.assign(s, { replay: 'ready', replayUrl: ZOOM }));
    expect(line(st)).toMatchObject({ state: 'replay', replayHref: '/learn/schedule?replay=dec26-s1' });
    expect(replayTargetOf(st.payload.sessions, 'dec26-s1', st.now)?.source).toEqual({ kind: 'link', href: ZOOM });
  });

  it('no link: Replay processing, no address, and nothing for the drawer to open', () => {
    for (const edit of [
      (s: Session) => Object.assign(s, { replay: 'ready' }),
      // Hidden by staff: the learner's snapshot drops the link and the replay.
      (s: Session) => Object.assign(s, { replay: 'ready', replayUrl: ZOOM, replayVisibility: 'hidden' }),
      // Still processing: the link is attached, the replay isn't published.
      (s: Session) => Object.assign(s, { replay: 'processing', replayUrl: ZOOM }),
    ]) {
      const st = at(edit);
      const l = line(st);
      // D-286: Dec 5 is 68 hours after the build ended, past the 48-hour window: Replay not available yet.
      expect(l.state).toBe('unavailable');
      expect(l).not.toHaveProperty('replayHref');
      expect(replayTargetOf(st.payload.sessions, 'dec26-s1', st.now)).toBeNull();
      expect(JSON.stringify(props(st))).not.toContain(ZOOM);
    }
  });

  it('the drawer opens only for one of the learner’s own sessions with a replay to watch', () => {
    const st = at((s) => Object.assign(s, { replay: 'ready', replayUrl: ZOOM }));
    for (const id of [null, undefined, '', 'nope', 'dec26-s2', 'feb27-s1']) expect(replayTargetOf(st.payload.sessions, id, st.now)).toBeNull();
    // The same session while staff have it live has no replay to open.
    expect(replayTargetOf(st.payload.sessions.map((x) => (x.id === 'dec26-s1' ? { ...x, live: true } : x)), 'dec26-s1', st.now)).toBeNull();
  });

  it('the drawer’s address keeps a page’s own query', () => {
    expect(replayHrefOf('/learn/week/1', 'dec26-s1')).toBe('/learn/week/1?replay=dec26-s1');
    expect(replayHrefOf('/learn/schedule?view=weeks', 'a b')).toBe('/learn/schedule?view=weeks&replay=a%20b');
  });

  // D-286: each week's status from time as well as progress, at the moments Connor named (Dec 4, 2026).
  describe('a week’s status reads time (D-286)', () => {
    const FRI = Date.parse('2026-12-04T22:55:00-06:00');
    const LIVE = Date.parse('2026-12-09T12:30:00-07:00');
    const AFTER = Date.parse('2026-12-10T15:00:00-07:00');
    const badges = (p: NonNullable<ReturnType<typeof props>>) => Object.fromEntries(weekRowsOf(p).map((r) => [r.week, r.badge]));
    const withReplay = (st: LearnState): LearnState => ({
      ...st,
      payload: { ...st.payload, sessions: st.payload.sessions.map((x) => (x.week === 1 ? { ...x, replay: 'ready' as const, replayUrl: ZOOM } : x)) },
    });

    it('Fri, Dec 4, 10:55 PM CT, nothing done: Week 0 Overdue since its due date, Week 1 Build ended, Week 2 Locked until its build', () => {
      const b = badges(props(learnState(FRI, false, {}))!);
      expect(b[0]).toEqual({ kind: 'overdue', label: `Overdue since ${fmt.day(Date.parse('2026-11-30T19:00:00Z'))}`, icon: 'flag' });
      expect(b[1]).toEqual({ kind: 'ended', label: 'Build ended', icon: 'clock' });
      expect(b[2]).toMatchObject({ kind: 'locked', label: expect.stringMatching(/^Locked until /) });
      // No past week says Upcoming.
      expect(b[0]!.kind).not.toBe('upcoming');
      expect(b[1]!.kind).not.toBe('upcoming');
    });

    it('with Week 1’s replay published to this learner: Replay available', () => {
      expect(badges(props(withReplay(learnState(FRI, false, {})))!)[1]).toEqual({ kind: 'replay', label: 'Replay available', icon: 'video' });
    });

    it('a past session’s line keeps its day and clock', () => {
      const w1 = weekRowsOf(props(withReplay(learnState(FRI, false, {})))!).find((r) => r.week === 1)!;
      expect(w1.sessions.map((x) => [x.state, x.past, x.when])).toEqual([
        ['replay', true, fmt.when(B1)],
        ['replay', true, fmt.when(Date.parse('2026-12-03T19:00:00Z'))],
      ]);
    });

    it('Wed, Dec 9, 12:30 PM MT: Week 2 is Live now', () => {
      const p = props(learnState(LIVE, false, {}))!;
      expect(badges(p)[2]).toEqual({ kind: 'live', label: 'Live now' });
      expect(weekRowsOf(p).find((r) => r.week === 2)).toMatchObject({ live: true });
    });

    it('Thu, Dec 10, 3 PM MT: Week 2’s build and Thursday office hours are over; its Friday office hours make it Next', () => {
      const st = learnState(AFTER, false, {});
      expect(badges(props(st)!)[2]).toEqual({ kind: 'next', label: 'Next' });
      expect(badges(props(st)!)[3]!.kind).toBe('locked');
      // Without the Friday office hours, every session of Week 2 is over: Build ended.
      const noFri = { ...st, payload: { ...st.payload, sessions: st.payload.sessions.filter((x) => x.id !== 'dec26-fri-oh2') } };
      expect(badges(props(noFri)!)[2]).toEqual({ kind: 'ended', label: 'Build ended', icon: 'clock' });
    });

    it('a week with steps done keeps the progress bar after its build; an overdue one says so even in progress', () => {
      const p = props(learnState(FRI, false, { 0: ['c1'], 1: ['c1'] }))!;
      const [w0, w1] = weekRowsOf(p);
      expect(w0).toMatchObject({ status: 'progress', badge: { kind: 'overdue' } });
      expect(w1).toMatchObject({ status: 'progress', badge: { kind: 'progress' } });
    });
  });
});
