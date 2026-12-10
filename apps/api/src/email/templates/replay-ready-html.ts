// The replay-ready email (`replay-ready`), rebuilt in the learner emails' branded design (`branded-html.ts`), following
// the cohort welcome (`cohort-welcome-html.ts`) and the session reminders (`session-reminder-html.ts`): the dark band
// with the wordmark, the eyebrow, the heading and its grey intro; a short letter; the light card and the dark Watch
// Replay button with its small print; the session's highlights; the numbered What to Do Next list; the dark office
// hours box when there is one ahead this week; the sign-off and the footer. No confetti. React Email is not used, as
// for the other learner emails: it would wrap and restyle the document.
//
// WHEN AND TO WHOM. Unchanged: `jobs/due.ts`'s `replayReady` decides (its window, the rm3 switch, the audience and the
// `replay-ready:<session>:<user>` keys). This file is only the words and the layout.
//
// FROM DATA, NOT TYPED HERE. The session's label ("Session 2", an office hour's "Week 2"), its title and number; the
// cohort's name with its noun ("December 2026 Cohort", `cohortLabel`); the week module's name and id, for the card and
// the button; the week number for "Keep Going in Week {n}"; the highlights staff wrote in Attach Replay; and the office
// hour, if any: its title, its time from its instant (MT first and CT after it, `sessionTimeMtCtParts`), and whether it
// is today, which the job works out at send time. The support address is `SUPPORT_EMAIL`.
//
// THE OPENING CHANGES FROM ONE SEND TO THE NEXT (D-297). The grey intro under the heading and the letter's first
// paragraph are one of six pairs Connor wrote (`REPLAY_READY_OPENINGS`), picked from the session alone
// (`replayOpeningIndex`): Week 1's build reads pair 1, Week 2's pair 2, and so on round the six, and the week's other
// replay (an office hour's) reads the pair three further on. So a retry, a preview and every reader of one send get the
// same words, and no two sends in a row repeat. Nothing else in the email moves.
//
// THE COHORT IS NAMED ONCE. The eyebrow says the program and then the cohort, so the cohort's part is its own name
// (`cohortLabel` drops a program's name that leads the stored one, as production's does).
//
// THE BUTTON OPENS THE AI EMPLOYEE PAGE, NOT ZOOM. The replay's link is staff's record (`replayUrl`) and stays out of the
// email: the page's own Watch Replay opens it in a new tab, which is what the small print says. `templates.test.tsx`
// asserts no `zoom.us` link reaches the HTML.

import { cohortLabel } from '@ai/core';
import { SUPPORT_EMAIL } from '@ai/core/offer';
import { sessionTimeMtCtParts } from '@ai/core/release';
import { LEARN_ORIGIN } from '@ai/core/skill-guides';
import {
  bandIntroRow,
  brandedEmailHtml,
  buttonRow,
  cardRow,
  closingRow,
  darkBoxRow,
  esc,
  fineRow,
  highlightListRows,
  keepTimeHalves,
  launchListRows,
  letterRow,
} from './branded-html';
import { ROUTES, absolute, employeePath } from './links';

/** An office hour in the same week, ahead of the send: what the dark box shows. */
export interface ReplayReadyOfficeHours {
  /** Its title, as staff typed it. */
  title: string;
  /** Its start instant and length in minutes. */
  start: number;
  mins: number;
  /** It starts on the send's own day (Mountain Time), so the box says "Today" for the date. */
  today: boolean;
}

export interface ReplayReadyInput {
  /**
   * The session's number, and its label when that is not "Session {n}" (an office hour's "Week 2"). A session with a
   * label of its own is the week's other replay, which is how the opening tells it from the build (`replayOpeningIndex`).
   */
  n: number;
  label?: string;
  /** The session's title, as staff typed it. */
  title: string;
  /**
   * The cohort's stored name ("December 2026", or production's "Amplified AI Accelerator · December 2026"). The copy
   * names it once, with its noun (`cohortLabel`). Absent: the eyebrow names the program only.
   */
  cohortName?: string;
  /** The week module's name ("Sales AI Employee") and id, for the card's line and the button. */
  employee: string;
  moduleId: string;
  /** The week for "Keep Going in Week {n}". Absent: the session's number. */
  week?: number;
  /** The reader's first name, or '' for none. */
  firstName: string;
  /** The highlights staff wrote in Attach Replay, one per item. None: the section and the letter's line are left out. */
  highlights: readonly string[];
  /** An office hour this week, still ahead at send. Absent: no third list item and no dark box. */
  officeHours?: ReplayReadyOfficeHours | null;
  appUrl?: string | null;
}

/**
 * The words that are the same in every send, in one place. Title Case headings, labels and buttons; no em dashes;
 * "MT / … CT" with every clock. The intro and the letter's first paragraph change with the session: `REPLAY_READY_OPENINGS`.
 */
export const REPLAY_READY_COPY = {
  subject: '🎬 The Replay Is Ready',
  /** The <title>: the subject without its emoji. */
  title: 'The Replay Is Ready',
  preheader: (label: string) => `The ${label} replay is up. Watch it, then bring your questions.`,
  eyebrow: (cohort: string) => `Amplified AI Accelerator · ${cohort}`,
  /** With no cohort named: the program alone. */
  eyebrowNoCohort: 'Amplified AI Accelerator',
  heading: (first: string) => (first ? `${first}, The Replay Is Ready` : 'The Replay Is Ready'),
  greeting: (first: string) => (first ? `Hi ${first},` : 'Hi,'),
  highlightsLead: 'Here are a few highlights from the session to bring back the big moments.',
  cardLine: (employee: string) => `The replay is on the ${employee} page.`,
  button: 'Watch Replay',
  fine: 'The replay opens in Zoom in a new tab.',
  highlightsHeading: 'Session Highlights',
  listHeading: 'What to Do Next',
  watch: {
    title: 'Watch the Replay',
    line: 'Catch anything you missed, pause wherever you need to, and build along at your own pace.',
  },
  keepGoing: (week: number) => ({
    title: `Keep Going in Week ${week}`,
    line: `Pick up your next steps in Week ${week}, so your build is ready for our next live session.`,
  }),
  officeHoursItem: {
    title: 'Come to Office Hours',
    line: 'Get your questions answered live, so nothing slows your build down this week.',
  },
  officeHoursLabel: 'Mark your calendar',
  officeHoursLine: 'Bring your questions and whatever you’re working on. We’ll get you unstuck and keep your build moving.',
  officeHoursButton: 'View the Session',
  today: 'Today',
  closing: 'Here’s to the journey ahead. We can’t wait to see what you build.',
  from: 'Connor and the Amplified Impact team',
  footerNote: (cohort: string) => `Amplified Impact, LLC. You’re getting this because you enrolled in the ${cohort}.`,
} as const;

/** One opening: the grey intro under the heading, and the letter's first paragraph that goes with it. */
export interface ReplayReadyOpening {
  intro: (title: string) => string;
  letter: string;
}

/**
 * The six openings, Connor's words (D-297), each intro with its own letter. The first pair is the email's copy up to
 * Dec 10, 2026 (D-276). No em or en dash, and the apostrophes are curly, as everywhere in these emails.
 */
export const REPLAY_READY_OPENINGS: readonly ReplayReadyOpening[] = [
  {
    intro: (title) =>
      `We just wrapped ${title}, and the replay is ready for you. I’m excited for you to watch it, and even more excited to keep building with you this week.`,
    letter:
      'What a session! Every time we build together, I watch this cohort get faster, sharper and more confident with AI, and this one was no exception. Watch the replay while it’s fresh, pause wherever you need to, and build right along with it.',
  },
  {
    intro: (title) =>
      `${title} is a wrap, and the replay is ready whenever you are. I loved building this one with you, and I can’t wait to see what you do with it this week.`,
    letter:
      'I always leave these live builds fired up, and this one was right up there with the best of them. Pull up the replay when you have a quiet block, pause as often as you like, and build your version step by step.',
  },
  {
    intro: (title) =>
      `The replay from ${title} is live and waiting for you. Grab a coffee, hit play, and let’s carry that momentum right into the rest of the week.`,
    letter:
      'Watching AI Implementers build in real time never gets old, and this session was full of great moments. Give the replay a watch while it’s fresh, then jump right into your own build with everything we covered.',
  },
  {
    intro: (title) =>
      `Thank you for showing up and building with me on ${title}. The replay is ready now, and I’m pumped to see how you put it to work this week.`,
    letter:
      'This is where the real progress happens, when we sit down and build side by side. If you missed anything or want a second look, the replay has every step ready for you to follow at your own pace.',
  },
  {
    intro: (title) =>
      `${title} is in the books, and your replay is up. Watch it while the ideas are fresh, and let’s keep this build moving together all week long.`,
    letter:
      'Your questions and energy made this session so much fun to lead, and I’m grateful for every one of you. Rewatch the parts that matter most to you, pause when you need a minute, and keep building right along with me.',
  },
  {
    intro: (title) =>
      `What a build we had on ${title}, and the replay is ready for you now. I can’t wait to see your own version come together as you follow along this week.`,
    letter:
      'Every week I get more excited about what this cohort is creating with AI, and this session was a big one. Carve out some time for the replay soon, follow along on your own setup, and bring your questions to our next live session.',
  },
];

/**
 * Which opening a session's replay email reads, as an index into `REPLAY_READY_OPENINGS`. From the session alone, so a
 * retry, a preview and every reader of one send get the same words, and a different session gets different ones.
 *
 * The week's number picks it, round the set: Week 1 is the first, Week 2 the second, Week 7 the first again. The week is
 * the one "Keep Going in Week {n}" names (`week`, else the session's number). A week can have two replays, its build's
 * and its office hour's (the session with a label of its own), a day apart: the office hour's reads the opening half
 * the set further on. With six openings that is three on, so in the order the emails go out (build, office hour, next
 * week's build, ...) no two in a row are the same, and neither are two weeks' builds or two weeks' office hours.
 */
export function replayOpeningIndex(input: Pick<ReplayReadyInput, 'n' | 'week' | 'label'>): number {
  const count = REPLAY_READY_OPENINGS.length;
  const week = input.week ?? input.n;
  const number = Number.isFinite(week) ? Math.trunc(week) : 1;
  const own = input.label?.trim();
  const second = own && own !== `Session ${input.n}` ? Math.floor(count / 2) : 0;
  return (((number - 1 + second) % count) + count) % count;
}

/** The opening a session's replay email reads (`replayOpeningIndex`). */
export const replayOpening = (input: Pick<ReplayReadyInput, 'n' | 'week' | 'label'>): ReplayReadyOpening =>
  REPLAY_READY_OPENINGS[replayOpeningIndex(input)]!;

const C = REPLAY_READY_COPY;

const watchHref = (input: ReplayReadyInput): string => absolute(employeePath(input.moduleId), input.appUrl);
const sessionsHref = (appUrl?: string | null): string => absolute(ROUTES.sessions, appUrl);

/** Everything that comes from data, worked out once for both outputs. Plain text: the HTML escapes it. */
function partsOf(input: ReplayReadyInput) {
  const first = input.firstName.trim();
  const label = input.label?.trim() || `Session ${input.n}`;
  const cohort = input.cohortName?.trim() ? cohortLabel(input.cohortName) : null;
  const opening = replayOpening(input);
  const highlights = input.highlights.map((h) => h.trim()).filter(Boolean);
  const oh = input.officeHours ?? null;
  const ohTime = oh
    ? (() => {
        const { day, time } = sessionTimeMtCtParts(oh.start, oh.mins);
        return `${oh.today ? C.today : day}, ${time}`;
      })()
    : null;
  const list = [C.watch, C.keepGoing(input.week ?? input.n), ...(oh ? [C.officeHoursItem] : [])].map((r, i) => ({
    n: String(i + 1).padStart(2, '0'),
    title: r.title,
    line: r.line,
  }));
  return {
    first,
    label,
    cohort,
    highlights,
    oh,
    ohTime,
    list,
    eyebrow: cohort ? C.eyebrow(cohort) : C.eyebrowNoCohort,
    intro: opening.intro(input.title.trim()),
    letter: [C.greeting(first), opening.letter, ...(highlights.length ? [C.highlightsLead] : [])],
  };
}

export function replayReadyHtml(input: ReplayReadyInput): string {
  const p = partsOf(input);
  return brandedEmailHtml({
    title: C.title,
    preheader: esc(C.preheader(p.label)),
    eyebrow: esc(p.eyebrow),
    heading: esc(C.heading(p.first)),
    underHeading: bandIntroRow(esc(p.intro)),
    ...(p.cohort ? { footerNote: esc(C.footerNote(p.cohort)) } : {}),
    rows: [
      letterRow(p.letter.map(esc)),
      cardRow(esc(p.label), esc(input.title.trim()), esc(C.cardLine(input.employee.trim()))),
      buttonRow(C.button, watchHref(input)),
      fineRow(C.fine),
      ...(p.highlights.length ? [highlightListRows(C.highlightsHeading, p.highlights.map(esc))] : []),
      launchListRows(C.listHeading, p.list.map((r) => ({ n: r.n, title: esc(r.title), line: esc(r.line) }))),
      ...(p.oh && p.ohTime
        ? [darkBoxRow(C.officeHoursLabel, esc(p.oh.title.trim()), keepTimeHalves(p.ohTime), esc(C.officeHoursLine), { label: C.officeHoursButton, href: sessionsHref(input.appUrl) })]
        : []),
      closingRow(C.closing, C.from),
    ].join('\n'),
  });
}

export function replayReadyText(input: ReplayReadyInput): string {
  const p = partsOf(input);
  return [
    C.heading(p.first),
    '',
    p.eyebrow,
    '',
    p.intro,
    '',
    ...p.letter.flatMap((para) => [para, '']),
    `${p.label} · ${input.title.trim()}`,
    C.cardLine(input.employee.trim()),
    '',
    `${C.button}: ${watchHref(input)}`,
    '',
    C.fine,
    '',
    ...(p.highlights.length ? [C.highlightsHeading, ...p.highlights.map((h) => `- ${h}`), ''] : []),
    C.listHeading,
    ...p.list.map((r) => `${r.n} ${r.title}: ${r.line}`),
    '',
    ...(p.oh && p.ohTime
      ? [C.officeHoursLabel, p.oh.title.trim(), p.ohTime, C.officeHoursLine, '', `${C.officeHoursButton}: ${sessionsHref(input.appUrl)}`, '']
      : []),
    C.closing,
    C.from,
    '',
    `Sign In: ${LEARN_ORIGIN}`,
    `Questions? Write to ${SUPPORT_EMAIL}.`,
    ...(p.cohort ? [C.footerNote(p.cohort)] : []),
  ].join('\n');
}
