// /learn, Home (D-177): artboards 01/02 (before launch) and 04/05 (live build) of the learner mockup.
//
// PURE: every string Home renders is computed here. The course's words are the API's; the learner's
// name is their snapshot row's; counts are real (the cohort's own enrolment) or the tile is not drawn.
// A learner whose plan has no course (Utah Life among them) gets Home without the cohort pieces: no
// hero, no AI employees, nothing coming up and no cohort card.

import { communityUrl, fmt, sessionCalendarCopy, sessionWeek } from '@ai/core';
import type { Cohort, Db, IconName, IcsEvent, Learner } from '@ai/core';
import { ACCELERATOR_SUPPORT_EMAIL } from '@ai/core/accelerator';
import { countWord, countdown, currentWeek, firstName, inAppAnnouncement, joinableSession, monthYear, partOfDay, sessionEndsAt, sessionPhase, upcomingSessions } from '@ai/core/learner';
import { COPY as COURSE_COPY } from '../course/Course.vm';
import { PRE_LAUNCH, whenOf } from '../library/PreLaunch';
import type { CoursePayload } from '../course/Course.vm';
import type { CourseLoad } from './data';
import { LABELS, REPLAY_WAIT, SUPPORT_HREF, WEEK_STATUS, addLabel, icsEvents, nextSessionIdOf, segments, sessionRow, statusWords, stepMeta, stepTitle, weekStatusOf, weekStatusText } from './learn.vm';
import type { Seg, SessionRowVM, Tone, WeekRow } from './learn.vm';
import type { CourseSession } from '../course/Course.vm';
import { replayWait, weekOverdue } from '@ai/core/week-status';
import { learnSchedule, learnSkills, learnStep } from './routes';
import { HIRE } from './Hire.vm';
import type { HireRow } from './Hire.vm';
import { KIT } from './WeekContent.vm';

/** D-183: the current portal's post-cohort block, in its Dashboard's own words. */
export const POST = {
  wrapped: 'Your Cohort Wrapped on',
  title: 'Office Hours Continue',
  help: 'Drop-In Build Help with',
  next: 'Next:',
  tba: 'Schedule TBA',
  host: 'your instructor',
  addOfficeHours: 'Add Office Hours to Calendar',
  rewatch: 'Rewatch Any Session',
} as const;

/** D-183: the in-app announcement's chrome, the current portal's banner's own words. */
export const BANNER = {
  open: 'Open',
  dismiss: 'Dismiss',
  session: 'Session',
  movedTo: 'moved to',
  updated: 'Calendar invite updated',
} as const;

export const HOME = {
  greeting: { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening' },
  // D-286: a countdown names what it counts to. "Starts in" a session; "Course opens in" before launch. Never "Goes live".
  startsIn: 'Starts in',
  courseOpensIn: 'Course opens in',
  officeHours: 'Office hours',
  overdueSince: 'Overdue since',
  allStepsDone: 'All steps done',
  markDeployed: 'Mark as deployed',
  deployedWord: 'deployed',
  timeLeft: 'Time left',
  replayAfter: 'The replay posts after.',
  ends: 'Ends',
  continueStep: 'Continue step',
  // D-286: the button at 0 steps done, as the week page says it.
  startStep: 'Start step',
  seeAll: 'See all',
  steps: 'steps',
  done: 'done',
  employees: 'Your AI employees',
  built: 'built',
  comingUp: 'Coming up',
  cohort: 'Your cohort',
  inCohort: 'in your cohort',
  questions: 'Questions? Email support',
  // D-187: today's Dashboard quick link's own name (D-10), now to the address the builder sets.
  community: 'Cohort Community',
  units: { days: 'days', day: 'day', hrs: 'hrs', hr: 'hr', min: 'min' },
} as const;

export interface CountPart {
  n: number;
  unit: string;
}

export interface HeroRightVM {
  /** D-286: what the countdown counts to, "Next live build · Week 2 · Leads That Pay". Absent before launch. */
  target?: string;
  label: string;
  icon: IconName;
  parts: CountPart[];
  /** What a screen reader hears for the timer. */
  aria: string;
  foot: string;
}

export type HeroVM =
  | {
      kind: 'step';
      tile: { icon: IconName; tone: Tone };
      eyebrow: string;
      title: string;
      meta: string;
      segs: Seg[];
      labels: string[];
      progressAria: string;
      doneText: string;
      primary: { label: string; href: string };
      secondary: { label: string; href: string };
      right: HeroRightVM | null;
      /** D-286: the learner's week is past its due date: "Overdue since Mon, Nov 30 · 12:00 PM MT / 1:00 PM CT". */
      overdue?: string;
    }
  | {
      kind: 'live';
      /** D-183: live now (Go Live, or under way), or inside its 15-minute join window. */
      state: 'live' | 'ready';
      tile: { icon: IconName; tone: Tone };
      eyebrow: string;
      title: string;
      meta: string;
      sessionId: string;
      joinLabel: string;
      open: { label: string; href: string } | null;
      right: HeroRightVM;
    }
  | {
      kind: 'next';
      eyebrow: string;
      title: string;
      meta: string;
      ics: IcsEvent[];
      addLabel: string;
      right: HeroRightVM;
    }
  /**
   * Bought, before the course opens to them: how long until it does, and (D-183) the pre-launch welcome
   * the current portal shows them on /course and the Skill Library, beside it.
   */
  | { kind: 'opens'; right: HeroRightVM; welcome: { title: string; starts: string; support: string; email: string; href: string } };

export interface CardVM {
  /** D-186: unique across the cards: a week's (`week:3`) or a non-course AI Employee's (`hire:<id>`). */
  key: string;
  /** The week, or null for a non-course AI Employee (D-186). */
  week: number | null;
  title: string;
  line: string;
  icon: IconName;
  tone: Tone;
  href: string;
  /** What a screen reader hears: "Foundations, 2 of 8". */
  aria: string;
  locked: boolean;
  current: boolean;
  live: boolean;
  foot:
    | { kind: 'bar'; segs: Seg[]; text: string }
    | { kind: 'built'; text: string }
    | { kind: 'text'; text: string }
    /** D-286: a week's status from time as well as progress, with its icon: Overdue, Replay available, Build ended, Next. */
    | { kind: 'status'; status: 'overdue' | 'replay' | 'ended' | 'next' | 'upcoming' | 'locked'; icon: 'alert' | 'play' | 'clock' | 'lock' | null; text: string }
    | null;
  weekLabel: string;
}

/**
 * D-183: the in-app announcement, as the current portal's Dashboard banner shows it: warning or info, its
 * title (a moved session's title re-read from the session, so it never goes stale), its body, when it was
 * sent, its action (the updated calendar invite for a moved session, else the Schedule) and Dismiss.
 */
export interface BannerVM {
  id: string;
  severity: 'info' | 'warning';
  title: string;
  body: string;
  when: string;
  abs: string;
  action: { label: string; kind: 'calendar'; ics: IcsEvent[]; name: string; toast: string } | { label: string; kind: 'nav'; href: string } | null;
  dismiss: string;
}

/**
 * D-183: the current portal's post-cohort block, once every session of the cohort is over: when it
 * wrapped, office hours that continue (the next one, with its calendar file), and Rewatch Any Session
 * (the latest replay's week page, where its player is, else the Schedule).
 */
export interface PostVM {
  kicker: string;
  title: string;
  meta: string;
  ics: IcsEvent[] | null;
  icsName: string;
  addLabel: string;
  rewatch: { label: string; href: string };
}

/**
 * D-183: the current portal's Session Card after a session, until the next session starts (D-286; it was 12 hours): "Replay Ready" with Watch Replay,
 * or "Session Ended" with the replay processing and Open the Build Kit. Both open the week's page, where
 * the player and the kit are.
 */
export interface RecentVM {
  state: 'replay' | 'processing';
  badge: string;
  title: string;
  note: string;
  action: { label: string; href: string };
}

export interface HomeVM {
  greeting: string;
  banner: BannerVM | null;
  post: PostVM | null;
  recent: RecentVM | null;
  lede: string | null;
  hero: HeroVM | null;
  employees: { heading: string; meta: string | null; schedule: { label: string; href: string }; cards: CardVM[] } | null;
  comingUp: { heading: string; rows: SessionRowVM[]; add: { label: string; ics: IcsEvent[] } | null } | null;
  cohort: {
    heading: string;
    month: string | null;
    stats: { figure: string; label: string }[];
    officeHours: { title: string; meta: string; href: string } | null;
    /** D-187: the cohort community, from the builder's Shared pages; null when it has no link. */
    community: { label: string; host: string; href: string } | null;
    support: { label: string; address: string; href: string };
  } | null;
  /** Home without the course: a way to the Skill Library, and why there is no course to show. */
  library: { note: string; label: string; href: string } | null;
}

/** "Good afternoon, Dana", by the time of day in the viewer's zone. */
export const greeting = (name: string, now: number): string => {
  const first = firstName(name);
  const hello = HOME.greeting[partOfDay(now)];
  return first ? `${hello}, ${first}` : hello;
};

export function countParts(at: number, now: number, withDays: boolean): CountPart[] {
  const c = countdown(at, now);
  // D-286: "1 day", "1 hr", and no "0 hrs" between a day count and the minutes.
  if (withDays && c.days > 0)
    return [
      { n: c.days, unit: c.days === 1 ? HOME.units.day : HOME.units.days },
      ...(c.hours > 0 ? [{ n: c.hours, unit: c.hours === 1 ? HOME.units.hr : HOME.units.hrs }] : []),
      { n: c.minutes, unit: HOME.units.min },
    ];
  const hours = c.days * 24 + c.hours;
  return hours > 0
    ? [
        { n: hours, unit: hours === 1 ? HOME.units.hr : HOME.units.hrs },
        { n: c.minutes, unit: HOME.units.min },
      ]
    : [{ n: c.minutes, unit: HOME.units.min }];
}

export const partsAria = (parts: CountPart[]): string => parts.map((x) => `${x.n} ${x.unit}`).join(', ');

/**
 * D-286: the hero's right side before a session: what it counts to (its kind, week and title), "Starts in", the
 * countdown, and when. It said only "Goes live in", beside a step of another week.
 */
function startsIn(s: Pick<CourseSession, 'start' | 'week' | 'title' | 'kind'>, now: number, rows: readonly WeekRow[] = []): HeroRightVM {
  const parts = countParts(s.start, now, true);
  const kind = s.kind === 'build' ? LABELS.nextBuild : HOME.officeHours;
  // The week's title ("Leads That Pay"), as the cards and the sidebar name it; the session's own title without one.
  const title = rows.find((r) => r.week === s.week)?.title ?? s.title;
  return { target: `${kind} · ${LABELS.week} ${s.week} · ${title}`, label: HOME.startsIn, icon: 'r2Jobs', parts, aria: `${HOME.startsIn} ${partsAria(parts)}`, foot: fmt.when(s.start) };
}

/** D-286: before launch, how long until the course opens to them. */
function courseOpens(at: number, now: number): HeroRightVM {
  const parts = countParts(at, now, true);
  return { label: HOME.courseOpensIn, icon: 'r2Jobs', parts, aria: `${HOME.courseOpensIn} ${partsAria(parts)}`, foot: fmt.when(at) };
}

/**
 * The cards. D-286: each week's foot is its status from time as well as progress (`weekStatus`, the Schedule's): a week
 * whose build is over reads Replay available or Build ended, a week past its due date reads Overdue since its date, a
 * locked week Locked until its date. The builder's words for not started and built (`statusLabels`) still win where
 * the status is just that.
 */
function cards(rows: readonly WeekRow[], sessions: readonly CourseSession[], current: WeekRow | null, liveWeek: number | null, now: number, v3: boolean): CardVM[] {
  const nextId = nextSessionIdOf(sessions, now);
  return rows.map((r): CardVM => {
    const live = liveWeek === r.week;
    const st = weekStatusOf(r, sessions, now, nextId);
    const words = statusWords(st);
    const foot: CardVM['foot'] =
      st.kind === 'locked'
        ? { kind: 'status', status: 'locked', icon: 'lock', text: words.label }
        : st.kind === 'deployed'
          ? { kind: 'built', text: v3 ? WEEK_STATUS.deployed : weekStatusText(r, 'built', LABELS.built) }
          : st.kind === 'overdue'
            ? { kind: 'status', status: 'overdue', icon: 'alert', text: words.label }
            : r.done > 0
              ? { kind: 'bar', segs: segments(r.steps), text: `${r.done} of ${r.total}` }
              : st.kind === 'replay' || st.kind === 'ended' || st.kind === 'next'
                ? { kind: 'status', status: st.kind, icon: words.icon === 'play' || words.icon === 'clock' ? words.icon : null, text: words.label }
                : { kind: 'text', text: weekStatusText(r, 'not_started', LABELS.notStarted) };
    const said = foot ? foot.text : r.state === 'locked' ? LABELS.locked : '';
    return {
      key: `week:${r.week}`,
      week: r.week,
      title: r.title,
      line: r.outcome,
      icon: r.icon,
      tone: r.tone,
      href: r.href,
      aria: said ? `${LABELS.week} ${r.week}, ${r.title}, ${said}` : `${LABELS.week} ${r.week}, ${r.title}`,
      locked: r.state === 'locked',
      current: liveWeek === null && current?.week === r.week && !r.deployed,
      live,
      foot,
      weekLabel: `${LABELS.week} ${r.week}`,
    };
  });
}

/**
 * D-186: a non-course AI Employee's card, after the course's weeks, as the current portal's Dashboard lists
 * every AI Employee: its progress, Built, or when it opens; its live build's session or Self-Paced.
 */
export function hireCard(r: HireRow): CardVM {
  const foot: CardVM['foot'] =
    r.state === 'locked'
      ? { kind: 'text', text: HIRE.teamTier }
      : r.state === 'soon'
        ? { kind: 'text', text: r.opensShort ?? HIRE.opens }
        : r.state === 'built'
          ? { kind: 'built', text: LABELS.built }
          : r.state === 'in_progress'
            ? { kind: 'bar', segs: Array.from({ length: r.total }, (_, i): Seg => (i < r.done ? 'd' : i === r.done ? 'c' : '')), text: `${r.done} of ${r.total}` }
            : { kind: 'text', text: LABELS.notStarted };
  return {
    key: `hire:${r.id}`,
    week: null,
    title: r.name,
    line: r.outcome,
    icon: r.icon,
    tone: r.tone,
    href: r.href,
    aria: `${r.name}, ${foot.text}`,
    locked: r.state === 'locked',
    current: false,
    live: false,
    foot,
    weekLabel: r.module.session ? `${KIT.fromSession} ${r.module.session}` : KIT.selfPaced,
  };
}

/** One session as a calendar file: Zoom in the location when it is stored, and the week page in the description. */
function inviteIcs(s: { id: string; n: number; title: string; start: number; mins: number; zoom: string }): IcsEvent {
  const copy = sessionCalendarCopy(s.zoom, sessionWeek(s));
  return {
    id: s.id,
    title: s.title,
    start: s.start,
    end: sessionEndsAt(s),
    ...(copy.location ? { url: copy.location, link: copy.location } : {}),
    desc: copy.details.replace(/\n/g, '\\n'),
  };
}

/** D-183: the announcement a learner's Home shows, by the current portal's rule (`inAppAnnouncement`). */
export function bannerVM(db: Pick<Db, 'announcements' | 'dismissed' | 'sessions'>, me: Learner | null, now: number): BannerVM | null {
  if (!me) return null;
  const raw = inAppAnnouncement(db, me);
  if (!raw) return null;
  const moved = raw.sessionId ? (db.sessions.find((x) => x.id === raw.sessionId) ?? null) : null;
  const label = raw.action ? raw.actionLabel || BANNER.open : '';
  return {
    id: raw.id,
    severity: raw.severity || 'info',
    title: moved ? `${BANNER.session} ${moved.n} ${BANNER.movedTo} ${fmt.dayPlain(moved.start)} · ${fmt.time(moved.start)}` : raw.title,
    body: raw.body || '',
    when: fmt.ago(raw.at, now),
    abs: fmt.abs(raw.at),
    action: !label
      ? null
      : raw.action === 'calendar' && moved
        ? { label, kind: 'calendar', ics: [inviteIcs(moved)], name: `session-${moved.n}.ics`, toast: BANNER.updated }
        : { label, kind: 'nav', href: learnSchedule() },
    dismiss: BANNER.dismiss,
  };
}

/**
 * The last live build that has ended (and isn't live again), by the current portal's rule. D-286: it stays until the
 * next session starts (it was 12 hours), so its replay link is there the morning after.
 */
export function recentVM(p: CoursePayload, rows: readonly WeekRow[], now: number): RecentVM | null {
  const s = p.sessions
    .filter((x) => x.kind === 'build' && !x.live && sessionEndsAt(x) <= now)
    .sort((a, b) => a.start - b.start)
    .pop();
  if (!s) return null;
  const end = sessionEndsAt(s);
  if (p.sessions.some((x) => x.id !== s.id && (x.live || (x.start >= end && x.start <= now)))) return null;
  const href = rows.find((r) => r.week === s.week)?.href ?? learnSchedule();
  return sessionPhase(s, now) === 'replay'
    ? { state: 'replay', badge: LABELS.replayReady, title: s.title, note: REPLAY_NOTE, action: { label: LABELS.watchReplay, href } }
    : { state: 'processing', badge: LABELS.sessionEnded, title: s.title, note: processingNote(s, end, now), action: { label: LABELS.openKit, href } };
}

/** The current portal's Session Card notes. */
const REPLAY_NOTE = 'Chapters and a searchable transcript are up.';
const PROCESSING_NOTE = 'Replay processing · usually within 2 hours';

/**
 * D-286: what a missing replay's note says by how long ago the session ended: the current portal's note for the first
 * two hours, then Replay processing, and Replay not available yet once 48 hours have passed (`replayWait`).
 */
export function processingNote(s: Pick<CourseSession, 'start' | 'mins'>, end: number, now: number): string {
  if (replayWait(s, now) === 'unavailable') return REPLAY_WAIT.unavailable;
  return now - end < 2 * 3600_000 ? PROCESSING_NOTE : REPLAY_WAIT.processing;
}

/**
 * The post-cohort block, by the current portal's rule: the cohort has started and no session is still
 * ahead or live. Its host is the first instructor a week names, else "your instructor".
 */
export function postVM(p: CoursePayload, cohort: Cohort | undefined, modules: readonly { instructor?: string }[], now: number, rows: readonly WeekRow[] = []): PostVM | null {
  if (!cohort || now <= cohort.start || !p.sessions.length) return null;
  if (p.sessions.some((s) => s.live || sessionEndsAt(s) > now)) return null;
  const oh = upcomingSessions(p.sessions, now, 'office_hours')[0] ?? null;
  const host = modules.find((m) => m.instructor)?.instructor || POST.host;
  return {
    kicker: `${POST.wrapped} ${fmt.date(cohort.end)}`,
    title: POST.title,
    meta: `${POST.help} ${host} · ${POST.next} ${oh ? `${fmt.day(oh.start)} · ${fmt.time(oh.start)}` : POST.tba}`,
    ics: oh ? icsEvents([oh]) : null,
    icsName: 'office-hours.ics',
    addLabel: POST.addOfficeHours,
    rewatch: { label: POST.rewatch, href: rewatchHref(p, rows, now) },
  };
}

/** Rewatch: the latest week whose live build's replay is published (its player), else the Schedule. */
function rewatchHref(p: CoursePayload, rows: readonly WeekRow[], now: number): string {
  const last = p.sessions
    .filter((s) => s.kind === 'build' && sessionPhase(s, now) === 'replay')
    .sort((a, b) => a.start - b.start)
    .pop();
  return (last && rows.find((r) => r.week === last.week && r.state !== 'locked')?.href) ?? learnSchedule();
}

/**
 * D-286: the week Home's hero is on. With LMS v3, a week is finished once it is deployed (the Schedule's and the
 * sidebar's rule), so a week with every step done waits on "Mark as deployed" instead of the hero moving on. Without
 * v3 there is no deploy, and every step done is finished, as before.
 */
export function homeWeek(rows: readonly WeekRow[], v3: boolean): WeekRow | null {
  if (!v3) return currentWeek(rows);
  const open = rows.filter((r) => r.state !== 'locked');
  return open.find((r) => !r.deployed) ?? open[open.length - 1] ?? null;
}

function courseHome(p: CoursePayload, rows: readonly WeekRow[], cohort: Cohort | undefined, now: number, v3: boolean): Omit<HomeVM, 'greeting' | 'banner' | 'post' | 'recent'> {
  // D-183: the session to join now: live (Go Live, or under way), else inside its 15-minute window.
  const live = joinableSession(p.sessions, now);
  const liveState = live && sessionPhase(live, now) === 'live' ? 'live' : 'ready';
  const nextBuild = upcomingSessions(p.sessions, now, 'build').find((s) => !s.live) ?? null;
  const cur = homeWeek(rows, v3);
  const step = cur?.steps.find((s) => s.current) ?? null;
  // D-286: the learner's week is past its due date and not done: the hero says so, and still names the next build.
  const due = cur?.module?.dueAt ?? null;
  const overdue =
    cur && due !== null && weekOverdue({ locked: false, deployed: cur.deployed, done: cur.done, total: cur.total, dueAt: due, now })
      ? `${HOME.overdueSince} ${fmt.when(due)}`
      : undefined;

  let hero: HeroVM | null = null;
  if (live) {
    const row = rows.find((r) => r.week === live.week);
    const ends = sessionEndsAt(live);
    const parts = countParts(ends, now, false);
    hero = {
      kind: 'live',
      state: liveState,
      tile: { icon: row?.icon ?? 'lvLive', tone: row?.tone ?? 'forest' },
      eyebrow: `${liveState === 'live' ? LABELS.liveNow : LABELS.startingSoon} · ${LABELS.week} ${live.week}`,
      title: live.title,
      meta: `${fmt.time(live.start)} · ${LABELS.zoom}`,
      sessionId: live.id,
      joinLabel: live.kind === 'build' ? LABELS.joinBuild : LABELS.join,
      open: row && row.state !== 'locked' ? { label: `${LABELS.open} ${row.title}`, href: row.href } : null,
      right:
        liveState === 'live'
          ? { label: HOME.timeLeft, icon: 'r2Jobs', parts, aria: partsAria(parts), foot: `${HOME.ends} ${fmt.time(ends)}. ${HOME.replayAfter}` }
          : startsIn(live, now, rows),
    };
  } else if (cur && step && cur.open) {
    hero = {
      kind: 'step',
      tile: { icon: cur.icon, tone: cur.tone },
      // D-286: "Week 0 · Up next · Step 1 of 8": the week, then the learner's one next step.
      eyebrow: `${LABELS.week} ${cur.week} · ${LABELS.upNext} · ${LABELS.step} ${step.n} of ${cur.total}`,
      title: stepTitle(step),
      meta: stepMeta(step, cur.open.module.platform || null),
      segs: segments(cur.steps),
      labels: cur.steps.map((s) => s.step.ch || s.step.text),
      progressAria: `${cur.done} of ${cur.total} steps done. ${LABELS.step} ${step.n}, ${stepTitle(step)}, is next.`,
      doneText: `${cur.done} of ${cur.total} ${HOME.done}`,
      // D-286: "Start step 1" until a step is done, as the week page says it.
      primary: { label: `${cur.done === 0 ? HOME.startStep : HOME.continueStep} ${step.n}`, href: learnStep(cur.week, step.n) },
      secondary: { label: `${HOME.seeAll} ${countWord(cur.total)} ${HOME.steps}`, href: cur.href },
      right: nextBuild ? startsIn(nextBuild, now, rows) : null,
      ...(overdue ? { overdue } : {}),
    };
  } else if (v3 && cur && cur.open && !cur.deployed && cur.total > 0 && cur.done >= cur.total) {
    // D-286 (finding 6): every step done, not deployed. The week page holds "Mark as deployed"; Home points at it.
    hero = {
      kind: 'step',
      tile: { icon: cur.icon, tone: cur.tone },
      eyebrow: `${LABELS.week} ${cur.week} · ${HOME.allStepsDone}`,
      title: `${HOME.markDeployed}: ${LABELS.week} ${cur.week}`,
      meta: cur.title,
      segs: segments(cur.steps),
      labels: cur.steps.map((s) => s.step.ch || s.step.text),
      progressAria: `${cur.done} of ${cur.total} steps done.`,
      doneText: `${cur.done} of ${cur.total} ${HOME.done}`,
      primary: { label: `${LABELS.open} ${LABELS.week} ${cur.week}`, href: cur.href },
      secondary: { label: `${HOME.seeAll} ${countWord(cur.total)} ${HOME.steps}`, href: cur.href },
      right: nextBuild ? startsIn(nextBuild, now, rows) : null,
    };
  } else if (nextBuild) {
    hero = {
      kind: 'next',
      eyebrow: LABELS.nextBuild,
      title: nextBuild.title,
      meta: fmt.when(nextBuild.start),
      ics: icsEvents([nextBuild]),
      addLabel: LABELS.addToCalendar,
      right: startsIn(nextBuild, now, rows),
    };
  }

  // D-286: with v3, "N deployed" (the Schedule's finished); without it, "N built" as before.
  const built = rows.filter((r) => (v3 ? r.deployed : r.state === 'built')).length;
  const coming = upcomingSessions(p.sessions, now)
    .filter((s) => !s.live)
    .slice(0, 3);
  const oh = upcomingSessions(p.sessions, now, 'office_hours')[0] ?? null;
  const enrolled = cohort?.enrolled ?? 0;

  return {
    // D-175: the pre-launch preview's line, as its copy string says it; otherwise the week's own question.
    lede: p.prelaunch ? (p.copy?.['course.prelaunch'] ?? null) : ((live ? rows.find((r) => r.week === live.week)?.open?.question : undefined) ?? cur?.open?.question ?? null),
    hero,
    employees: {
      heading: HOME.employees,
      meta: built > 0 ? `${built} ${v3 ? HOME.deployedWord : HOME.built}` : null,
      schedule: { label: LABELS.schedule, href: learnSchedule() },
      cards: cards(rows, p.sessions, cur, live && liveState === 'live' ? live.week : null, now, v3),
    },
    comingUp: coming.length
      ? { heading: HOME.comingUp, rows: coming.map(sessionRow), add: { label: addLabel(coming.length), ics: icsEvents(coming) } }
      : null,
    cohort: {
      heading: HOME.cohort,
      month: cohort ? monthYear(cohort.start) : null,
      // Real counts only: the cohort's enrolment is its learners' rows (D-018). Nothing else is drawn.
      stats: enrolled > 0 ? [{ figure: fmt.num(enrolled), label: HOME.inCohort }] : [],
      officeHours: oh ? { title: oh.title, meta: fmt.when(oh.start), href: learnSchedule() } : null,
      community: communityVM(p),
      support: { label: HOME.questions, address: ACCELERATOR_SUPPORT_EMAIL, href: SUPPORT_HREF },
    },
    library: null,
  };
}

/**
 * D-187 (D-10): the Cohort Community link, to the address staff set in the builder's Shared pages
 * (`intro.community`); its line is the address's own site, never a member count. Null without a link,
 * or with one that isn't an http or https address.
 */
export function communityVM(p: CoursePayload): { label: string; host: string; href: string } | null {
  const href = communityUrl(p.course.intro.community);
  if (!href) return null;
  return { label: HOME.community, host: new URL(href).host.replace(/^www\./, ''), href };
}

/** Home without the course: the greeting, and the Skill Library their plan opens. No cohort pieces. */
const NO_COURSE: Omit<HomeVM, 'greeting' | 'banner' | 'post' | 'recent'> = {
  lede: null,
  hero: null,
  employees: null,
  comingUp: null,
  cohort: null,
  // D-179: the learner portal's own Skill Library.
  library: { note: COURSE_COPY.lockedNote, label: COURSE_COPY.library, href: learnSkills() },
};

/**
 * Home. `db` is the learner's snapshot, for the in-app announcement (D-183); without it no banner is drawn.
 * Every learner sees their announcement, with the course or without it, as on the current portal.
 */
export function homeVM(
  load: CourseLoad,
  rows: readonly WeekRow[],
  cohorts: readonly Cohort[],
  me: Learner | null,
  name: string,
  now: number,
  db?: Pick<Db, 'announcements' | 'dismissed' | 'sessions'>,
  hires: readonly HireRow[] = [],
  /** D-286: whether LMS v3 draws for this visit (`v3For`): a week is finished once deployed. */
  opts: { v3?: boolean } = {},
): HomeVM {
  const v3 = !!opts.v3;
  const hello = { greeting: greeting(name, now), banner: db ? bannerVM(db, me, now) : null, post: null, recent: null };
  if (load.kind === 'ready') {
    // R-5 Phase 4 (D-261): the viewer's own cohort; staff previewing have none.
    const cohort = me ? cohorts.find((c) => c.id === me.cohortId) : undefined;
    const modules = rows.map((r) => r.module).filter((m): m is NonNullable<typeof m> => !!m);
    const post = postVM(load.payload, cohort, modules, now, rows);
    // Without v3 there is no deploy: every step done is finished (`deployed` stands for built).
    const view = v3 ? rows : rows.map((r) => ({ ...r, deployed: r.deployed || r.state === 'built' }));
    const home = courseHome(load.payload, view, cohort, now, v3);
    // D-186: the non-course AI Employees' cards follow the course's weeks.
    const employees = home.employees && hires.length ? { ...home.employees, cards: [...home.employees.cards, ...hires.map(hireCard)] } : home.employees;
    return { ...hello, ...home, employees, post, recent: post ? null : recentVM(load.payload, rows, now) };
  }
  if (load.kind === 'paused') return { ...hello, ...NO_COURSE, lede: COURSE_COPY.paused, library: { note: COURSE_COPY.pausedNote, label: COURSE_COPY.billing, href: '/api/billing/portal' } };
  if (load.kind === 'failed') return { ...hello, ...NO_COURSE, lede: COURSE_COPY.failed, library: null };
  if (load.kind === 'upcoming') {
    const welcome = { title: PRE_LAUNCH.title, starts: PRE_LAUNCH.starts(whenOf(load.opensAt)), support: PRE_LAUNCH.support, email: ACCELERATOR_SUPPORT_EMAIL, href: SUPPORT_HREF };
    return { ...hello, ...NO_COURSE, library: null, hero: { kind: 'opens', right: courseOpens(load.opensAt, now), welcome } };
  }
  return { ...hello, ...NO_COURSE };
}
