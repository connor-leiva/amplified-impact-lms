// D-225: the props of the v3 components, as `handoff/lms-v3/src/sample-data.js` and HANDOFF.md §2 describe them.
// Types only: the components are the package's, converted to TSX and nothing else.
import type { MouseEvent } from 'react';
import type { CalItem } from './CalMenu';
import type { SessionState } from './session';

export type StepStatus = 'done' | 'progress' | 'waiting' | 'idle';
export type Role = 'owner' | 'operator';

export interface WeekStep {
  n: number;
  title: string;
  href: string;
  role: string;
  who: Role[];
  time: string;
  minutes: number;
  doneWhen: string;
  status: StepStatus;
  waitsOn?: number;
  /** D-286: the title of the step it waits on, so the chip names it ("Waiting on step 6: Hand Over the Logins"). */
  waitsOnTitle?: string;
}

export interface KitAct {
  icon: string;
  label: string;
  act?: string;
  copyText?: string;
  onClick?: (e?: MouseEvent) => void;
}

export interface KitRow {
  icon: string;
  title: string;
  meta: string;
  href?: string;
  form?: string;
  tags?: { label: string; hi?: boolean }[];
  acts?: KitAct[];
}

export type RefBlock =
  | { type: 'ul'; items: string[] }
  | { type: 'fine'; text: string }
  | { type: 'scale'; items: [number | string, string][] }
  | { type: 'dl'; rows: { dt: string; dd: string | string[]; small?: string }[] };

export interface WeekProps {
  n: number;
  title: string;
  open: boolean;
  /** D-286: the header's badge, the week's status (the Schedule's words). Absent: the package's "Open". */
  badge?: StatusBadge;
  question: string;
  purpose: string;
  crumbs: { label: string; href?: string }[];
  tags: { icon: string; label: string }[];
  steps: WeekStep[];
  roles: { id: string; label: string; count: number; summary: string }[];
  deployed: boolean;
  deployedWhen: string;
  platform: string;
  /** Absent on the last week: there is no next week to open (D-273). */
  next?: { n: number; title: string; href: string };
  libraryHref: string;
  supportEmail: string;
  note: { initials: string; name: string; text: string } | null;
  kit: { label: string; rows: KitRow[] }[];
  reference: { title: string; blocks: RefBlock[] }[];
  /** D-234: a live week's sessions, drawn as the locked week's "Build it live" list. A self-paced week has none. */
  sessions?: WeekSession[];
}

/** D-234: one of a live week's sessions: the locked week's row, with the Schedule's state on its line. */
export interface WeekSession {
  title: string;
  kind: string;
  when: string;
  tile: [string, string];
  state?: SessionState;
  replayHref?: string;
  /** D-286: as `ScheduleSession.past`. */
  past?: boolean;
}

/** The chrome words (sample-data.js › sampleLabels). */
export interface WeekLabels {
  open: string; upNext: string; doneWhen: string; deployedWhen: string;
  start: string; continue: string; markDeployed: string; undo: string;
  deployed: string; deployedTitle: string;
  stepsDone: string; allDone: string;
  stepsTitle: string; showStepsFor: string;
  done: string; inProgress: string; waitingOn: string; ready: string;
  forThisWeek: string; inStepOrder: string; openLibrary: string; copied: string;
  instructorNote: string; whyThisWeek: string; questions: string;
  reference: string; nextWeek: string;
  /** D-234: the heading over a live week's sessions (the locked week's words). */
  buildLive?: string;
}

/** What the page works out from `steps` (one source: the hero, the list and the finish row read it). */
export interface WeekView {
  nextI: number;
  allDone: boolean;
  deployed: boolean;
  doneN: number;
  left: number;
}

export interface ScheduleSession {
  icon: string;
  title: string;
  when?: string;
  id?: string;
  state?: SessionState;
  replayHref?: string;
  /** D-286: the session is over; its line keeps its day and clock before Ended, Replay processing or Watch replay. */
  past?: boolean;
  /** "Zoom", on a session that can still be joined. */
  where?: string;
  /** "Join opens 15 minutes before." while the window is shut. */
  joinNote?: string;
  /** The join route, once the window is open or the session is live. */
  joinHref?: string;
  /** Add to calendar, the same menu a live build's hero uses while it is waiting. */
  calendar?: CalItem[];
}

export interface ScheduleWeekRow {
  week: number;
  title: string;
  href: string;
  tile: [string, string];
  outcome: string;
  sessions: ScheduleSession[];
  live?: boolean;
  status?: 'idle' | 'progress' | 'done';
  done?: number;
  total?: number;
  next?: boolean;
  locked?: boolean;
  /**
   * D-286: the week's status from time as well as progress (`weekStatus`), with its words and icon. The right-hand
   * badge draws it; `status` still keys the row's tint (`progress` for a week with steps done).
   */
  badge?: StatusBadge;
  break?: undefined;
}
/** D-286: a week's status as a badge: its kind (the CSS key), its words and its icon (a v3 sprite name, or none). */
export interface StatusBadge {
  kind: 'deployed' | 'live' | 'locked' | 'overdue' | 'progress' | 'next' | 'replay' | 'ended' | 'upcoming';
  label: string;
  icon?: string;
}
export type ScheduleRow = ScheduleWeekRow | { break: string; text: string };

export interface ScheduleNext {
  week: number;
  kind: string;
  title: string;
  day: string;
  date: string;
  when: string;
  length: string;
  where: string;
  start: string;
  minutes: number;
  joinBefore: number;
  joinHref?: string;
  weekHref: string;
  cta: string;
  calendar: CalItem[];
  mode?: 'wait' | 'join' | 'live';
}

export interface ScheduleProps {
  sub: string;
  title: string;
  calendarHref: string;
  calendarAllHref: string;
  next: ScheduleNext | null;
  groups: { label: string; note?: string; rows: ScheduleRow[] }[];
}

export interface LockedWeekProps {
  n: number;
  title: string;
  outcome: string;
  question: string;
  opens: string;
  opensAt: string;
  /** D-286: the badge's words, "Locked until Wed, Dec 9". Absent: the package's "Locked". */
  lockedLabel?: string;
  sessions: { title: string; kind: string; when: string; tile: [string, string] }[];
  calendarHref: string;
  back: { label: string; href: string };
  crumbs: { label: string; href?: string }[];
}

/** A form (src/forms/week-0-intake.json): the LMS's CourseIntake plus `required`, and the drawer's own words. */
export interface FormQuestion {
  id: string;
  label: string;
  help?: string;
  kind: 'short' | 'long' | 'choice' | 'multi';
  options?: string[];
  required?: boolean;
}
export interface FormUi {
  title: string; kicker: string; sub: string; submitLabel: string;
  submittedTitle: string; submittedText: string;
  optional: string; needText: string; needChoice: string;
  /** D-236: the finished state's word on the button and the meter ("Signed", "Ready"). Absent: "Submitted". */
  submittedLabel?: string;
  /**
   * D-246: a download button on the submitted banner ("Download Your Answers (PDF)"), the team's answers as a PDF.
   * Absent: the banner is the package's, words only.
   */
  submittedPdfLabel?: string;
}
export interface FormDef {
  id: string;
  ui: FormUi;
  intake: { intro?: string; sections: { title: string; intro?: string; questions: FormQuestion[] }[] };
}
export type FormAnswers = Record<string, string | string[]>;
export type FormStatus = 'new' | 'draft' | 'submitted';
export interface FormInitial { status: FormStatus; answers: FormAnswers; savedLabel?: string; submittedShort?: string }

// D-231: the Community (`handoff/lms-v3/src/components/Community.jsx`, `src/data/community.samples.json`).
export interface CommunityUi {
  title: string; lede: string; all: string; spaces: string; pinned: string; hidden: string; staff: string; threads: string; newest: string;
  none: string; start: string; space: string; threadTitle: string; titleHint: string; details: string; detailsHint: string; cohortReads: string;
  postThread: string; posted: string; postingAs: string; how: string; howLines: string[]; back: string; reply: string; replyHint: string;
  replyReads: string; postReply: string; edit: string; save: string; cancel: string; delete: string; deleteThread: string; deleteReply: string;
  edited: string; about: string; startedBy: string; lastReply: string; noReplies: string; staffOnly: string; staffSee: string; pin: string;
  unpin: string; hide: string; show: string; hideThread: string; showThread: string; needSpace: string; needTitle: string; needDetails: string;
  needReply: string; justNow: string;
}
export interface CmPerson { name: string; team: string; initials: string; staff?: boolean }
export interface CmSpace { id: string; label: string }
/** A list row, in activity order. */
export interface CmThreadRow { id: number | string; href: string; space: string; title: string; pinned?: boolean; hidden?: boolean; activity: string; replies: number; excerpt: string; by: string }
/** A post this viewer may see. `fresh`: it was just posted, and rises in. */
export interface CmPost { id: number | string; by: string; when: string; body: string; edited?: boolean; hidden?: boolean; fresh?: boolean }
export interface CmThread { id: number | string; space: string; spaceLabel: string; title: string; pinned?: boolean; hidden?: boolean; posts: CmPost[] }

// D-230: Turn in (`handoff/lms-v3/src/components/TurnIn.jsx`, `src/data/turn-in.samples.json`).
export interface TiKind { title: string; sub: string; noteLabel: string; privacy?: string; minutesLabel?: string; minutesHint?: string }
export interface TurnInUi {
  turnIn: string; view: string; agent: string; drop: string; or: string; choose: string; types: string; uploaded: string; remove: string;
  submit: string; submitted: string; done: string; newVersion: string; sentTo: string; bannerTitle: string; files: string; by: string;
  needFile: string; wait: string; tooMany: string; badType: string; tooBig: string;
  kinds: Record<'live_read' | 'checkpoint', TiKind>;
}
/** One step that asks for a file: `id` is its kind. */
export interface TiAsk { id: string; kind: 'live_read' | 'checkpoint'; step: number; kicker: string }
/** What the team turned in last for an ask. Never what staff did with it. */
export interface TiSub { files: { name: string; size: string; href?: string }[]; note: string; minutes: string; by: string; when: string }
/** A file as the drawer hands it to `onSubmit`. */
export interface TiFileIn { name: string; size: string; file: File }
