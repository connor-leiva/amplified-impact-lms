// The cohort welcome (`cohort-welcome`), in the Week 0 Is Open email's design (`week0-open-html.ts`, Connor's v2, #263),
// as Connor asked on Nov 25, 2026: the same dark band with the wordmark, the one-time confetti GIF, the eyebrow, the
// heading and its grey intro, the light card, the dark button and its small print, the numbered list, the dark Live
// Build box, the sign-off and the footer. React Email is not used, as for the other learner emails.
//
// WHO READS IT. A team owner who enrolls after the switch came on, so after launch: Week 0 is already open for them.
// The send logic, the switch (off) and the audience are `jobs/welcome.ts`'s, unchanged.
//
// TWO VERSIONS OF THREE LINES (D-275). While Week 0's Due is still ahead at send, the preview line, the card's line and
// the Live Build box's line name the due date, as before. Once it is behind the owner (`week0DuePassed`: they enrolled
// after it, or the welcome goes out after it), Connor's late-buyer copy replaces those three lines: Week 0 is already
// open, start now, and get as far as you can before the first live build. Everything else, design included, is shared.
//
// FROM DATA, NOT TYPED HERE. The cohort's name with its noun ("December 2026 Cohort", `cohortLabel`); Week 0's due time
// (its Due) and the first live build's range, each from its instant, MT first and CT after it (`dueTimeMtCt`,
// `sessionTimeMtCt`); Week 0's title and step count; whether the "How the LMS Works" tour is live (D-252: only then does
// the email mention it); and the set-password link's life, from the token's own TTL. The support address is
// `SUPPORT_EMAIL`. No task count: the baseline item names none (D-275), so the email never reads a step's table.

import { cohortLabel, welcomeSubject } from '@ai/core';
import { countWord } from '@ai/core/learner';
import { SUPPORT_EMAIL } from '@ai/core/offer';
import { dueTimeMtCt, sessionTimeMtCt, sessionTimeMtCtParts } from '@ai/core/release';
import { LEARN_ORIGIN } from '@ai/core/skill-guides';
import { WEEK0_LEARN_PATH } from '@ai/core/week0-open';
import { SET_PASSWORD_TTL_MS } from '../../auth/tokens';
import {
  CONFETTI_MOBILE_CSS,
  WEEK0_CONFETTI_URL,
  bandIntroRow,
  brandedEmailHtml,
  buttonRow,
  cardRow,
  closingRow,
  confettiRow,
  darkBoxRow,
  esc,
  fineRow,
  keepTimeHalves,
  launchListRows,
} from './branded-html';
import { absolute } from './links';

export interface CohortWelcomeInput {
  /**
   * The cohort's stored name ("December 2026", or production's "Amplified AI Accelerator · December 2026"). The copy
   * names it once, with its noun and without the program's name (`cohortLabel`, D-297).
   */
  cohortName: string;
  /** The reader's first name, or '' for none. */
  firstName: string;
  /** Week 0's Due, its title as the course page shows it, and its step count. */
  week0DueAt: number;
  week0Title: string;
  week0Steps: number;
  /** D-275: Week 0's Due is behind this owner (`week0DuePassed`), so the copy names no due date (the late-buyer copy). */
  week0DuePassed: boolean;
  /** D-252: the "How the LMS Works" tour is flagged in Week 0's Media, so it opens on sign-in. */
  tour: boolean;
  /** The first live build's start, and its length in minutes (`welcomeSchedule`'s `session1At`, `session1Mins`). */
  liveBuildAt: number;
  liveBuildMins: number;
  /** A set-password link, for an owner with no password and no Google account. */
  setPasswordUrl?: string | null;
  appUrl?: string | null;
}

/** How long a set-password link lasts, in hours, from the token's own TTL. */
const LINK_HOURS = Math.round(SET_PASSWORD_TTL_MS / 3_600_000);

/** The words, in one place. Title Case headings and labels, no em dashes, "MT / … CT" with every clock. */
export const COHORT_WELCOME_COPY = {
  preheader: (due: string) => `You’re in! Week 0 is open, and it’s due ${due}.`,
  /** D-275: the preview line once Week 0's Due is behind the owner. */
  preheaderLate: 'You’re in! Week 0 is already open. Start now so you’re ready for our first live build.',
  eyebrow: (cohort: string) => `Amplified AI Accelerator · ${cohort}`,
  heading: (first: string) => (first ? `${first}, You’re In!` : 'You’re In!'),
  intro: (cohort: string) =>
    `Welcome to the ${cohort}. Your access to the Amplified AI Accelerator is live, Week 0 is already open, and we couldn’t be more excited to build with you.`,
  gifAlt: (cohort: string) => `Confetti popping to welcome you to the ${cohort}`,
  cardLabel: 'Start here',
  cardTitle: 'Week 0 Is Open',
  cardLine: 'Week 0 gets you, your team and your AI ready, so you hit the ground running in Week 1. It’s due',
  /** D-275: the card's line once Week 0's Due is behind the owner. */
  cardLineLate:
    'Week 0 gets you, your team and your AI ready, so you hit the ground running in Week 1. It’s already open, so start now and catch up before our first live build.',
  button: 'Start Week 0',
  findWeek0: 'Sign in, then click Week 0. If you still see the Skill Library, reload the page.',
  setPasswordLabel: 'Set Your Password',
  setPasswordFine: `This link works once and expires in ${LINK_HOURS} hours.`,
  signInLink: 'Haven’t set a password yet? On the sign-in page, choose Email Me a Sign-In Link Instead and we’ll send you a secure link.',
  listHeading: 'What to Do First',
  tour: {
    title: 'Watch How the LMS Works',
    line: 'A quick tour of your new home for the Accelerator. It opens when you sign in, and it’s pinned at the top of Week 0. Watch it with your AI Implementer.',
  },
  startWeek0: (title: string, steps: number) => ({
    title: `Start Week 0 · ${title}`,
    line: `${title} is the Week 0 course, and it has ${countWord(steps)} steps. A few belong to the owner and a few belong to your AI Implementer.`,
  }),
  invite: {
    title: 'Invite Your AI Implementer',
    line: 'Your AI Implementer is a person on your team, not software. Name them and send their invite.',
  },
  /** D-275: Connor's approved item. No task count, so no layout of the baseline step changes it. */
  baseline: {
    title: 'Start Your Time Baseline',
    line: 'Time the work you already do. We’ll measure against it for the rest of the cohort.',
  },
  buildLabel: 'Mark your calendar',
  buildTitle: 'Our First Live Build',
  buildLine: (dueDay: string) => `Finish Week 0 by ${dueDay}, so you and your AI Implementer can build your first hire live with the cohort.`,
  /** D-275: the Live Build box's line once Week 0's Due is behind the owner. */
  buildLineLate: 'Get as far as you can on Week 0 before then, so you and your AI Implementer can build your first hire live with the cohort.',
  closing: 'Here’s to the journey ahead. We can’t wait to see what you build.',
  from: 'Connor and the Amplified Impact team',
  footerNote: (cohort: string) => `Amplified Impact, LLC. You’re getting this because you enrolled in the ${cohort}.`,
} as const;

const C = COHORT_WELCOME_COPY;

const startHref = (appUrl?: string | null): string => absolute(WEEK0_LEARN_PATH, appUrl);

/** The list, numbered in order: the tour first when it is live. */
function listOf(input: CohortWelcomeInput): { n: string; title: string; line: string }[] {
  const rows = [
    ...(input.tour ? [C.tour] : []),
    C.startWeek0(input.week0Title.trim(), input.week0Steps),
    C.invite,
    C.baseline,
  ];
  return rows.map((r, i) => ({ n: String(i + 1).padStart(2, '0'), title: r.title, line: r.line }));
}

/**
 * Everything that comes from data, worked out once for both outputs. The three lines that name Week 0's due date come in
 * two versions (D-275): `late` is the late-buyer copy, with no date in it. `cardLine` is HTML (each due-time half kept on
 * one line); `cardText` is the same words for the plain text.
 */
function partsOf(input: CohortWelcomeInput) {
  const cohort = cohortLabel(input.cohortName);
  const late = input.week0DuePassed;
  const dueLong = dueTimeMtCt(input.week0DueAt, { year: true });
  return {
    cohort,
    subject: welcomeSubject(input.cohortName),
    first: input.firstName.trim(),
    preheader: late ? C.preheaderLate : C.preheader(dueTimeMtCt(input.week0DueAt)),
    cardLine: late ? esc(C.cardLineLate) : `${C.cardLine} ${keepTimeHalves(dueLong)}.`,
    cardText: late ? C.cardLineLate : `${C.cardLine} ${dueLong}.`,
    buildLine: late ? C.buildLineLate : C.buildLine(sessionTimeMtCtParts(input.week0DueAt).day),
    build: sessionTimeMtCt(input.liveBuildAt, input.liveBuildMins),
    list: listOf(input),
  };
}

const link = (href: string, label: string): string =>
  `<a href="${esc(href)}" style="color:#1f4d40; text-decoration:underline;">${label}</a>`;

export function cohortWelcomeHtml(input: CohortWelcomeInput): string {
  const p = partsOf(input);
  const password = input.setPasswordUrl
    ? `First time signing in? ${link(input.setPasswordUrl, C.setPasswordLabel)} first. ${C.setPasswordFine}`
    : C.signInLink;
  return brandedEmailHtml({
    // The <title> is the subject without its emoji.
    title: esc(p.subject.replace(/^🎉\s*/, '')),
    preheader: esc(p.preheader),
    eyebrow: esc(C.eyebrow(p.cohort)),
    heading: esc(C.heading(p.first)),
    mobileCss: [CONFETTI_MOBILE_CSS],
    afterLogo: confettiRow(WEEK0_CONFETTI_URL, esc(C.gifAlt(p.cohort))),
    underHeading: bandIntroRow(esc(C.intro(p.cohort))),
    footerNote: esc(C.footerNote(p.cohort)),
    rows: [
      cardRow(C.cardLabel, C.cardTitle, p.cardLine),
      buttonRow(C.button, startHref(input.appUrl)),
      fineRow(C.findWeek0),
      fineRow(password),
      launchListRows(C.listHeading, p.list.map((r) => ({ n: r.n, title: esc(r.title), line: esc(r.line) }))),
      darkBoxRow(C.buildLabel, C.buildTitle, keepTimeHalves(p.build), esc(p.buildLine)),
      closingRow(C.closing, C.from),
    ].join('\n'),
  });
}

export function cohortWelcomeText(input: CohortWelcomeInput): string {
  const p = partsOf(input);
  return [
    C.heading(p.first),
    '',
    C.eyebrow(p.cohort),
    '',
    C.intro(p.cohort),
    '',
    C.cardLabel,
    C.cardTitle,
    p.cardText,
    '',
    `${C.button}: ${startHref(input.appUrl)}`,
    '',
    C.findWeek0,
    '',
    ...(input.setPasswordUrl ? [`First time signing in? ${C.setPasswordLabel} first: ${input.setPasswordUrl}`, C.setPasswordFine] : [C.signInLink]),
    '',
    C.listHeading,
    ...p.list.map((r) => `${r.n} ${r.title}: ${r.line}`),
    '',
    C.buildLabel,
    C.buildTitle,
    p.build,
    p.buildLine,
    '',
    C.closing,
    C.from,
    '',
    `Sign In: ${LEARN_ORIGIN}`,
    `Questions? Write to ${SUPPORT_EMAIL}.`,
    C.footerNote(p.cohort),
  ].join('\n');
}
