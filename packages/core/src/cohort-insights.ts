// Learner Insights (D-278, SPEC-learner-insights.md § 12): Cohort › Insights, the view-models of its six views, its four
// tiles and its drawers. PURE: no clock, no I/O. The API route and the fixture build hand in plain rows, and the screens
// draw what comes back.
//
// WHO COUNTS. The one roster rule (`rosterLearners`, D-202, D-267): a cohort's learners, test accounts out. "Show Test
// Accounts" adds the cohort's test learners back (`users.is_test`, the only one being accelerator-test@amplifiedimpact.io),
// so staff can verify with it. N is always the learners counted here, never `Cohort.enrolled`.
//
// WHAT IS READ (PR 1, D-278). Only what exists today: the staff snapshot's learners, their progress, their checks and their
// video progress (`video_progress.max_pct`, the longest single visit), and the daily usage rows (`usage_daily`,
// `skill_opens_daily`) the API reads for the cohort. Later PRs add the event log, the merged watch spans and active time.
//
// Times print MT / CT (`adminStamp`). Program days are America/Chicago (`programDay`), like `usage_daily`.

import { cohortRun } from './cohort-run';
import { rosterLearners } from './cohort-roster';
import { adminStamp } from './console-view';
import { addDays, dayLabel, dayList, programDay, programDayStart } from './console-usage';
import { isCheck } from './checklist';
import { INSIGHT_TARGETS, SURFACE_LABEL, fillTarget } from './learner-events';
import type { InsightKind, InsightTarget, LearnerEventName, LearnerSurface } from './learner-events';
import { moduleForSession } from './sessions';
import { VIDEO_FINISHED, videoIdOf } from './video';
import type { CheckBlock, PathBlock, VideoBlock } from './course-types';
import type { AIEmployee, Db, Learner, Step } from './types';

// ================================================================================================
// The words
// ================================================================================================

export const INSIGHTS_VIEWS = [
  ['videos', 'Videos'],
  ['steps', 'Steps'],
  ['time', 'Time'],
  ['people', 'People'],
  ['clicks', 'Never Clicked'],
  ['usage', 'Usage'],
] as const;
export type InsightsView = (typeof INSIGHTS_VIEWS)[number][0];
export const isInsightsView = (v: unknown): v is InsightsView => INSIGHTS_VIEWS.some(([id]) => id === v);

export const INSIGHTS_RANGES = [
  ['7d', 'Last 7 Days'],
  ['30d', 'Last 30 Days'],
  ['cohort', 'Whole Cohort'],
] as const;
export type InsightsRange = (typeof INSIGHTS_RANGES)[number][0];
export const isInsightsRange = (v: unknown): v is InsightsRange => INSIGHTS_RANGES.some(([id]) => id === v);
export const rangeLabel = (r: InsightsRange): string => INSIGHTS_RANGES.find(([id]) => id === r)![1];

export type InsightsPath = 'claude' | 'chatgpt';
export const PATH_LABEL: Readonly<Record<InsightsPath, string>> = { claude: 'Claude', chatgpt: 'ChatGPT' };

/** A heatmap cell: Done, Partial, Opened, Not Started, Locked (spec § 12.3). Never colour alone: each has a word. */
export type StepState = 'done' | 'partial' | 'opened' | 'none' | 'locked';
export const STEP_STATE_LABEL: Readonly<Record<StepState, string>> = {
  done: 'Done',
  partial: 'Partial',
  opened: 'Opened',
  none: 'Not Started',
  locked: 'Locked',
};
export const STEP_STATES: readonly StepState[] = ['done', 'partial', 'opened', 'none', 'locked'];

export type VideoStatus = 'Finished' | 'Partial' | 'Not Started';

/** "42 min", "1 h 5 min" (spec § 12.1). */
export function minutesLabel(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** "4:05": seconds as minutes and seconds. */
export const clockOf = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const weekdayOf = (day: string): number => new Date(`${day}T12:00:00Z`).getUTCDay();
/** "Tue, Dec 8": a program day, as a bar's name says it. */
export const dayShort = (day: string): string => `${WEEKDAY[weekdayOf(day)]}, ${dayLabel(day)}`;
/** "Tuesday, December 8": a program day, as a timeline's day head says it. */
export const dayLong = (day: string): string => {
  const [, m, d] = day.split('-').map(Number) as [number, number, number];
  return `${WEEKDAY_LONG[weekdayOf(day)]}, ${MONTH_LONG[m - 1]} ${d}`;
};

const median = (xs: readonly number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const i = s.length >> 1;
  return s.length % 2 ? s[i]! : (s[i - 1]! + s[i]!) / 2;
};
const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
export const insightsMedian = median;

// ================================================================================================
// The rows the API hands in
// ================================================================================================

/** One learner's one program day of `usage_daily` and `skill_opens_daily`. */
export interface InsightsUsageRow {
  userId: string;
  day: string;
  signIns: number;
  joins: number;
  guideOpens: number;
  lessonPlays: number;
}

/** `GET /api/console/insights/:cohortId/summary`. */
export interface InsightsSummary {
  cohortId: string;
  /** The first recorded learner event or active-time row, epoch ms; null before any. */
  trackingStartedAt: number | null;
  /** The first day `usage_daily` holds a lesson play, or null (the Usage note: "Counted from {date}"). */
  lessonPlaysSince: number | null;
}

/** `GET /api/console/insights/:cohortId/usage`. */
export interface InsightsUsage {
  cohortId: string;
  from: string;
  to: string;
  rows: InsightsUsageRow[];
}

/**
 * D-280: one learner's clicks on one thing, from `learner_events`: an event name and what it named, with the first and
 * last time. Page views are not here; `opened` carries them.
 */
export interface InsightsClickRow {
  userId: string;
  name: LearnerEventName;
  moduleId: string | null;
  target: string | null;
  first: number;
  last: number;
}

/** `GET /api/console/insights/:cohortId/clicks` (D-280). */
export interface InsightsClicks {
  cohortId: string;
  rows: InsightsClickRow[];
  /** The steps each learner has opened (a `page_view` with a module and a step), as `moduleId:stepId`. */
  opened: { userId: string; step: string }[];
}

/** D-281: one learner's watching of one video, added up across visits (`video_watch`). */
export interface InsightsWatchRow {
  userId: string;
  moduleId: string;
  videoId: string;
  watchedS: number;
  durationS: number;
  visits: number;
  /** Epoch ms. */
  lastAt: number;
  completedAt: number | null;
}

/** `GET /api/console/insights/:cohortId/videos` (D-281). */
export interface InsightsVideos {
  cohortId: string;
  rows: InsightsWatchRow[];
}

/**
 * D-282: one learner's active seconds on one key on one program day (`learner_time`, summed over its five-minute
 * buckets). `last` is the latest bucket's end, epoch ms.
 */
export interface InsightsTimeRow {
  userId: string;
  day: string;
  moduleId: string;
  stepId: string;
  surface: LearnerSurface;
  seconds: number;
  watching: number;
  last: number;
}

/** `GET /api/console/insights/:cohortId/time` (D-282). */
export interface InsightsTime {
  cohortId: string;
  rows: InsightsTimeRow[];
}

/** Everything the six views read, beside the snapshot. */
export interface InsightsData {
  summary: InsightsSummary;
  usage: InsightsUsage;
  /** D-280: absent before the click log is read (and in a build without it). */
  clicks?: InsightsClicks;
  /** D-281: the merged watch rows; absent before they are read. */
  videos?: InsightsVideos;
  /** D-282: active time; absent before it is read. */
  time?: InsightsTime;
}

// ================================================================================================
// The model: the cohort's learners, its weeks and steps, its videos, and what each learner did
// ================================================================================================

export interface InsLearner {
  id: string;
  name: string;
  team: string;
  teamId: string | null;
  test: boolean;
  path: InsightsPath;
  /** `users.last`: the last sign-in, or null for never. */
  lastSignIn: number | null;
  /** The last thing seen of them: a sign-in, a usage day, a check, a video save. 0 for never. */
  lastActive: number;
}

export interface InsStep {
  /** `moduleId:stepId`. */
  key: string;
  moduleId: string;
  stepId: string;
  /** The week's number and the step's. */
  w: number;
  s: number;
  title: string;
  /** The check ids on each path. */
  checks: Record<InsightsPath, string[]>;
  /** The videos on the step, by `InsVideo.key`. */
  videos: string[];
}

export interface InsWeek {
  n: number;
  moduleId: string;
  title: string;
  open: boolean;
  steps: InsStep[];
}

export interface InsVideo {
  /** `moduleId|videoId|stepId`. */
  key: string;
  moduleId: string;
  videoId: string;
  stepKey: string;
  w: number;
  s: number;
  title: string;
  /** The path that shows it, or null when both do. */
  path: InsightsPath | null;
  durationS: number | null;
}

export interface InsVideoRec {
  /** Whole percent, 0 to 100. */
  pct: number;
  /** The last save, epoch ms; 0 for none. */
  lastAt: number;
  /** The furthest point, seconds, or null when unknown. */
  far: number | null;
  /** Visits, or null before the merged watch rows (PR 4). */
  visits: number | null;
  status: VideoStatus;
}

export interface InsightsModel {
  cohortId: string;
  now: number;
  range: InsightsRange;
  /** The range's program days, first and last. */
  from: string;
  to: string;
  learners: InsLearner[];
  weeks: InsWeek[];
  /** Every step of the open weeks. */
  openSteps: InsStep[];
  videos: InsVideo[];
  /** A learner's record of a video they can see (`rec(learnerId, videoKey)`), or null for a video they can't. */
  rec: (learnerId: string, videoKey: string) => InsVideoRec | null;
  state: (learnerId: string, stepKey: string) => StepState;
  usage: InsightsUsageRow[];
  trackingStartedAt: number | null;
  lessonPlaysSince: number | null;
  /** Whether Opened is drawn: once page views are recorded (D-280). */
  opened: boolean;
  /** D-280: the learners' clicks (counted learners only), and the things worth clicking in the open weeks. */
  clicks: InsightsClickRow[];
  things: ClickThing[];
  /** D-282: whether active time has been read, and its rows (counted learners only). */
  timeLoaded: boolean;
  time: InsightsTimeRow[];
  /** Active seconds of one learner, in the range or since tracking started. */
  seconds: (learnerId: string, inRange: boolean) => number;
}

/** One thing worth clicking, as Never Clicked lists it (spec § 12.6). */
export interface ClickThing {
  /** The registry id, then what it names: `kit:r_12`, `calendar:s_3`, `transcript:m_week1`. */
  id: string;
  label: string;
  kind: InsightKind;
  where: string;
  /** The week, or null for a thing on no week. */
  w: number | null;
  /** Whether a click names this thing. */
  match: (r: InsightsClickRow) => boolean;
}

export interface InsightsModelInput {
  db: Db;
  cohortId: string;
  now: number;
  range: InsightsRange;
  showTest: boolean;
  data: InsightsData | null;
}

const DAY_MS = 86_400_000;

/** The learner's path: their saved choice, else Claude. */
export function pathOf(u: Pick<Learner, 'coursePrefs'>): InsightsPath {
  const v = u.coursePrefs?.find((p) => p.key === 'path')?.value;
  return v === 'chatgpt' ? 'chatgpt' : 'claude';
}

const blocksOf = (step: Step, p: InsightsPath): readonly PathBlock[] => step.paths?.[p]?.blocks ?? [];
const isVideo = (b: PathBlock): b is VideoBlock => b.type === 'video';

/** The cohort's learners by the one rule, and its test learners when the switch is on. */
export function insightsLearners(db: Db, cohortId: string, showTest: boolean): Learner[] {
  const counted = rosterLearners(db, cohortId).filter((u) => u.test !== true);
  if (!showTest) return counted;
  const ids = new Set(counted.map((u) => u.id));
  const tests = db.users.filter((u) => u.test === true && u.cohortId === cohortId && !ids.has(u.id));
  return [...counted, ...tests];
}

/** The days a range covers, ending today (program zone). Whole Cohort starts on the cohort's first day. */
export function rangeDays(range: InsightsRange, now: number, cohortStart: number | null): { from: string; to: string } {
  const to = programDay(now);
  if (range === '7d') return { from: addDays(to, -6), to };
  if (range === '30d') return { from: addDays(to, -29), to };
  const from = cohortStart !== null ? programDay(cohortStart) : addDays(to, -29);
  return { from: from > to ? to : from, to };
}

export function insightsModel(input: InsightsModelInput): InsightsModel {
  const { db, cohortId, now, range, showTest, data } = input;
  const co = db.cohorts.find((c) => c.id === cohortId) ?? null;
  const { from, to } = rangeDays(range, now, co?.start ?? null);
  const people = insightsLearners(db, cohortId, showTest);
  const usage = (data?.usage.rows ?? []).filter((r) => people.some((u) => u.id === r.userId));

  // Weeks, steps and videos: the cohort's run.
  const run = cohortRun(db, cohortId);
  const videos: InsVideo[] = [];
  const weeks: InsWeek[] = run.map((rw) => {
    const m: AIEmployee = rw.module;
    const open = rw.opensAt === null || rw.opensAt <= now;
    const steps = (m.checklist ?? []).map((step, i): InsStep => {
      const key = `${m.id}:${step.id}`;
      const checks = {
        claude: blocksOf(step, 'claude').filter(isCheck).map((b: CheckBlock) => b.id),
        chatgpt: blocksOf(step, 'chatgpt').filter(isCheck).map((b: CheckBlock) => b.id),
      };
      const found = new Map<string, InsVideo>();
      for (const p of ['claude', 'chatgpt'] as const) {
        for (const b of blocksOf(step, p).filter(isVideo)) {
          if (b.tour) continue;
          const videoId = videoIdOf(b);
          const prev = found.get(videoId);
          if (prev) {
            if (prev.path !== p) prev.path = null;
            continue;
          }
          found.set(videoId, {
            key: `${m.id}|${videoId}|${step.id}`,
            moduleId: m.id,
            videoId,
            stepKey: key,
            w: rw.n,
            s: i + 1,
            title: b.title?.trim() || step.text,
            path: p,
            durationS: typeof b.durationS === 'number' && b.durationS > 0 ? b.durationS : null,
          });
        }
      }
      // A video on only one path is that path's; when a step has a single path, its video is everyone's.
      const single = !step.paths?.claude || !step.paths?.chatgpt;
      const vs = [...found.values()].map((v) => (single ? { ...v, path: null } : v));
      videos.push(...vs);
      return { key, moduleId: m.id, stepId: step.id, w: rw.n, s: i + 1, title: step.text, checks, videos: vs.map((v) => v.key) };
    });
    return { n: rw.n, moduleId: m.id, title: m.course?.title ?? m.name, open, steps };
  });
  const openSteps = weeks.filter((w) => w.open).flatMap((w) => w.steps);
  const stepByKey = new Map(weeks.flatMap((w) => w.steps.map((s) => [s.key, { s, open: w.open }] as const)));
  const videoByKey = new Map(videos.map((v) => [v.key, v]));
  const byId = new Map(people.map((u) => [u.id, u]));

  const lastUsage = new Map<string, string>();
  for (const r of usage) if (r.day > (lastUsage.get(r.userId) ?? '')) lastUsage.set(r.userId, r.day);
  // D-282: active time, the counted learners' only.
  const timeLoaded = data?.time != null;
  const time = (data?.time?.rows ?? []).filter((r) => byId.has(r.userId) && r.seconds > 0);
  const lastTime = new Map<string, number>();
  for (const r of time) lastTime.set(r.userId, Math.max(lastTime.get(r.userId) ?? 0, r.last));
  const stepTime = new Set(time.filter((r) => r.surface === 'step' && r.stepId).map((r) => `${r.userId}\n${r.moduleId}:${r.stepId}`));
  const secIn = new Map<string, number>();
  const secAll = new Map<string, number>();
  for (const r of time) {
    secAll.set(r.userId, (secAll.get(r.userId) ?? 0) + r.seconds);
    if (r.day >= from && r.day <= to) secIn.set(r.userId, (secIn.get(r.userId) ?? 0) + r.seconds);
  }

  const learners = people.map((u): InsLearner => {
    const team = u.teamId ? db.teams.find((t) => t.id === u.teamId) : undefined;
    const lastDay = lastUsage.get(u.id);
    const lastActive = Math.max(
      0,
      u.last ?? 0,
      lastDay ? programDayStart(lastDay) : 0,
      lastTime.get(u.id) ?? 0,
      ...(u.checks ?? []).map((c) => c.checkedAt ?? 0),
      ...(u.videoProgress ?? []).map((v) => v.updatedAt),
    );
    return { id: u.id, name: u.name, team: team?.name ?? (u.test ? 'Test Account' : 'None'), teamId: team?.id ?? null, test: u.test === true, path: pathOf(u), lastSignIn: u.last, lastActive };
  });
  const learnerById = new Map(learners.map((l) => [l.id, l]));

  // D-281: the merged watch rows, the counted learners' only.
  const watchLoaded = data?.videos != null;
  const watchOf = new Map((data?.videos?.rows ?? []).filter((r) => byId.has(r.userId)).map((r) => [`${r.userId}\n${r.moduleId}\n${r.videoId}`, r] as const));
  const recCache = new Map<string, InsVideoRec | null>();
  const rec = (learnerId: string, videoKey: string): InsVideoRec | null => {
    const k = `${learnerId}\n${videoKey}`;
    if (recCache.has(k)) return recCache.get(k)!;
    const v = videoByKey.get(videoKey);
    const l = learnerById.get(learnerId);
    const u = byId.get(learnerId);
    let out: InsVideoRec | null = null;
    if (v && l && u && (v.path === null || v.path === l.path)) {
      const row = (u.videoProgress ?? []).find((x) => x.moduleId === v.moduleId && x.videoId === v.videoId);
      // D-281: the larger of the longest single visit and every visit added up (spec § 5.4, item 6).
      const w = watchOf.get(`${learnerId}\n${v.moduleId}\n${v.videoId}`) ?? null;
      const single = row ? Math.min(1, Math.max(0, row.maxPct)) : 0;
      const union = w && w.durationS > 0 ? Math.min(1, w.watchedS / w.durationS) : 0;
      const frac = Math.max(single, union, w?.completedAt != null ? VIDEO_FINISHED : 0);
      const pct = Math.round(frac * 100);
      out = {
        pct,
        lastAt: Math.max(row?.updatedAt ?? 0, w?.lastAt ?? 0),
        far: row && row.lastPositionS > 0 ? Math.round(row.lastPositionS) : null,
        visits: watchLoaded ? (w?.visits ?? 0) : null,
        status: frac >= VIDEO_FINISHED ? 'Finished' : pct > 0 ? 'Partial' : 'Not Started',
      };
    }
    recCache.set(k, out);
    return out;
  };

  // D-280: the click log, the learners' only, and the steps they have opened. Opened is drawn once it is read.
  const clicksData = data?.clicks ?? null;
  const opened = clicksData !== null;
  const clicks = (clicksData?.rows ?? []).filter((r) => byId.has(r.userId));
  const openedSteps = new Set((clicksData?.opened ?? []).filter((o) => byId.has(o.userId)).map((o) => `${o.userId}\n${o.step}`));
  const things = clickThings(db, weeks, cohortId);

  const state = (learnerId: string, stepKey: string): StepState => {
    const hit = stepByKey.get(stepKey);
    if (!hit) return 'none';
    if (!hit.open) return 'locked';
    const u = byId.get(learnerId);
    const l = learnerById.get(learnerId);
    if (!u || !l) return 'none';
    const st = hit.s;
    if (u.progress[st.moduleId]?.steps.includes(st.stepId)) return 'done';
    const marks = (u.checks ?? []).filter((c) => c.moduleId === st.moduleId && c.stepId === st.stepId && c.checked);
    const ids = st.checks[l.path].length ? st.checks[l.path] : st.checks[l.path === 'claude' ? 'chatgpt' : 'claude'];
    if (ids.length && ids.every((id) => marks.some((m) => m.itemId === id))) return 'done';
    if (marks.length) return 'partial';
    if (st.videos.some((vk) => (rec(learnerId, vk)?.pct ?? 0) > 0)) return 'partial';
    // D-282: time on the step is Partial too (spec § 12.3).
    if (stepTime.has(`${learnerId}\n${stepKey}`)) return 'partial';
    if (opened && openedSteps.has(`${learnerId}\n${stepKey}`)) return 'opened';
    return 'none';
  };

  return {
    cohortId,
    now,
    range,
    from,
    to,
    learners,
    weeks,
    openSteps,
    videos,
    rec,
    state,
    usage,
    trackingStartedAt: data?.summary.trackingStartedAt ?? null,
    lessonPlaysSince: data?.summary.lessonPlaysSince ?? null,
    opened,
    clicks,
    things,
    timeLoaded,
    time,
    seconds: (learnerId, inRange) => (inRange ? secIn : secAll).get(learnerId) ?? 0,
  };
}

// ================================================================================================
// Shared pieces of the views
// ================================================================================================

/** A learner's videos in the open weeks they can see, with their records. */
export function learnerVideos(m: InsightsModel, learnerId: string, week: number | null = null): { v: InsVideo; r: InsVideoRec }[] {
  const open = new Set(m.weeks.filter((w) => w.open).map((w) => w.n));
  return m.videos.flatMap((v) => {
    if (!open.has(v.w) || (week !== null && v.w !== week)) return [];
    const r = m.rec(learnerId, v.key);
    return r ? [{ v, r }] : [];
  });
}

export interface LearnerFacts {
  videosFinished: number;
  videosTotal: number;
  /** The mean watched percent of their open videos, 0 to 100. */
  videoAvg: number;
  stepsDone: number;
  stepsTotal: number;
  /** No activity in the last 7 days. */
  quiet: boolean;
  /** Watched under 25 percent of the open weeks' videos, on average. */
  attention: boolean;
}

export function learnerFacts(m: InsightsModel, l: InsLearner): LearnerFacts {
  const vs = learnerVideos(m, l.id);
  const avg = vs.length ? sum(vs.map((x) => x.r.pct)) / vs.length : 0;
  return {
    videosFinished: vs.filter((x) => x.r.status === 'Finished').length,
    videosTotal: vs.length,
    videoAvg: avg,
    stepsDone: m.openSteps.filter((s) => m.state(l.id, s.key) === 'done').length,
    stepsTotal: m.openSteps.length,
    quiet: !(l.lastActive >= m.now - 7 * DAY_MS),
    attention: vs.length > 0 && avg < 25,
  };
}

/** "Find a learner or team". */
export const findsLearner = (l: Pick<InsLearner, 'name' | 'team'>, q: string): boolean => !q.trim() || `${l.name} ${l.team}`.toLowerCase().includes(q.trim().toLowerCase());

/** "Week 1, Step 2". */
export const stepLabel = (s: Pick<InsStep, 'w' | 's'>): string => `Week ${s.w}, Step ${s.s}`;

/** "Week 1, Step 2, Claude Path" / "…, Both Paths". */
export const videoWhere = (v: InsVideo): string => `${stepLabel(v)}, ${v.path ? `${PATH_LABEL[v.path]} Path` : 'Both Paths'}`;

/** A stamp, or "Never". */
export const stampOr = (t: number | null | undefined, never = 'Never'): string => (t ? adminStamp(t) : never);

// ================================================================================================
// The four tiles (spec § 12.1)
// ================================================================================================

export interface InsightsTiles {
  active: number;
  n: number;
  /** Average of each learner's mean watched percent, whole percent. */
  videoAvg: number;
  /** Median active minutes per learner in the range. */
  timeMedian: number;
  quiet: number;
}

export function insightsTiles(m: InsightsModel, minutesInRange: (learnerId: string) => number = (id) => m.seconds(id, true) / 60): InsightsTiles {
  const facts = m.learners.map((l) => ({ l, f: learnerFacts(m, l) }));
  const withVideos = facts.filter((x) => x.f.videosTotal > 0);
  return {
    active: facts.filter((x) => !x.f.quiet).length,
    n: m.learners.length,
    videoAvg: withVideos.length ? Math.round(sum(withVideos.map((x) => x.f.videoAvg)) / withVideos.length) : 0,
    timeMedian: median(m.learners.map((l) => minutesInRange(l.id))),
    quiet: facts.filter((x) => x.f.quiet).length,
  };
}

// ================================================================================================
// Videos (spec § 12.2)
// ================================================================================================

export interface VideoFilters {
  week: number | null;
  path: InsightsPath | null;
  status: VideoStatus | null;
  q: string;
}
export const NO_VIDEO_FILTERS: VideoFilters = { week: null, path: null, status: null, q: '' };

export interface VideoRowVM {
  video: InsVideo;
  started: number;
  finished: number;
  notStarted: number;
  /** Of the learners who can see it. */
  n: number;
  median: number;
  lastAt: number;
}

export interface VideoLearnerRowVM {
  learner: InsLearner;
  started: number;
  finished: number;
  n: number;
  avg: number;
  lastAt: number;
}

export interface VideosVM {
  /** No video in an open week. */
  noneOpen: boolean;
  /** No one has pressed play. */
  noPlays: boolean;
  byVideo: VideoRowVM[];
  byLearner: VideoLearnerRowVM[];
}

const videoShown = (m: InsightsModel, f: VideoFilters) => {
  const open = new Set(m.weeks.filter((w) => w.open).map((w) => w.n));
  return m.videos.filter((v) => open.has(v.w) && (f.week === null || v.w === f.week) && (!f.path || !v.path || v.path === f.path));
};

export function videosVM(m: InsightsModel, f: VideoFilters): VideosVM {
  const open = new Set(m.weeks.filter((w) => w.open).map((w) => w.n));
  const learners = m.learners.filter((l) => findsLearner(l, f.q) && (!f.path || l.path === f.path));
  const shown = videoShown(m, f);
  const byVideo = shown
    .map((v): VideoRowVM & { sts: VideoStatus[] } => {
      const rs = learners.flatMap((l) => {
        const r = m.rec(l.id, v.key);
        return r ? [r] : [];
      });
      const started = rs.filter((r) => r.pct > 0).length;
      return {
        video: v,
        n: rs.length,
        started,
        finished: rs.filter((r) => r.status === 'Finished').length,
        notStarted: rs.length - started,
        median: median(rs.map((r) => r.pct)),
        lastAt: Math.max(0, ...rs.map((r) => r.lastAt)),
        sts: rs.map((r) => r.status),
      };
    })
    .filter((r) => r.n > 0 && (!f.status || r.sts.includes(f.status)))
    .sort((a, b) => b.notStarted - a.notStarted || a.video.w - b.video.w || a.video.s - b.video.s)
    .map(({ sts: _sts, ...r }) => r);
  const keys = new Set(shown.map((v) => v.key));
  const byLearner = learners
    .map((l): VideoLearnerRowVM & { sts: VideoStatus[] } => {
      const rs = learnerVideos(m, l.id).filter((x) => keys.has(x.v.key)).map((x) => x.r);
      return {
        learner: l,
        n: rs.length,
        started: rs.filter((r) => r.pct > 0).length,
        finished: rs.filter((r) => r.status === 'Finished').length,
        avg: rs.length ? sum(rs.map((r) => r.pct)) / rs.length : 0,
        lastAt: Math.max(0, ...rs.map((r) => r.lastAt)),
        sts: rs.map((r) => r.status),
      };
    })
    .filter((r) => r.n > 0 && (!f.status || r.sts.includes(f.status)))
    .sort((a, b) => a.avg - b.avg || a.learner.name.localeCompare(b.learner.name))
    .map(({ sts: _sts, ...r }) => r);
  const anyOpen = m.videos.some((v) => open.has(v.w));
  const anyPlay = m.learners.some((l) => learnerVideos(m, l.id).some((x) => x.r.pct > 0));
  return { noneOpen: !anyOpen, noPlays: anyOpen && !anyPlay, byVideo, byLearner };
}

export type VideoDrawerFilter = 'All' | 'Started' | 'Finished' | 'Not Started';

export interface VideoDrawerRowVM {
  learner: InsLearner;
  rec: InsVideoRec;
}

/** A video's drawer: one row per learner who can see it, least watched first. */
export function videoDrawerVM(m: InsightsModel, videoKey: string, st: VideoDrawerFilter): VideoDrawerRowVM[] {
  return m.learners
    .flatMap((l) => {
      const r = m.rec(l.id, videoKey);
      return r ? [{ learner: l, rec: r }] : [];
    })
    .filter((x) => st === 'All' || (st === 'Started' ? x.rec.pct > 0 : x.rec.status === st))
    .sort((a, b) => a.rec.pct - b.rec.pct || a.learner.name.localeCompare(b.learner.name));
}

// ================================================================================================
// Steps (spec § 12.3)
// ================================================================================================

export type StepsSort = 'last' | 'name' | 'progress';
export const STEPS_SORTS: readonly (readonly [StepsSort, string])[] = [
  ['last', 'Sort By Last Active'],
  ['name', 'Sort By Name'],
  ['progress', 'Sort By Progress'],
];

export interface StepsFilters {
  week: number | null;
  /** Find a team. */
  q: string;
  highlight: StepState | null;
  sort: StepsSort;
  mode: 'learners' | 'teams';
}
export const NO_STEPS_FILTERS: StepsFilters = { week: null, q: '', highlight: null, sort: 'last', mode: 'learners' };

export interface StepCellVM {
  step: InsStep;
  state: StepState;
  /** The cell's accessible name: "Riley Chen, Week 1, Step 7: Done". */
  label: string;
}

export interface StepsRowVM {
  /** A learner's id, or a team's name. */
  id: string;
  name: string;
  sub: string;
  learnerIds: string[];
  cells: StepCellVM[];
}

export interface StepsColumnVM {
  step: InsStep;
  /** Whole percent done of the rows' learners; null for a locked step or no rows. */
  pctDone: number | null;
}

export interface StepsVM {
  weeks: { n: number; title: string; open: boolean; span: number }[];
  columns: StepsColumnVM[];
  rows: StepsRowVM[];
  noneOpen: boolean;
  noLearners: boolean;
}

export function stepsVM(m: InsightsModel, f: StepsFilters): StepsVM {
  const weeks = m.weeks.filter((w) => f.week === null || w.n === f.week);
  const steps = weeks.flatMap((w) => w.steps);
  const ql = f.q.trim().toLowerCase();
  const learners = m.learners.filter((l) => !ql || l.team.toLowerCase().includes(ql));
  const facts = new Map(learners.map((l) => [l.id, learnerFacts(m, l)]));
  const cell = (name: string, ids: readonly string[], s: InsStep): StepCellVM => {
    const states = ids.map((id) => m.state(id, s.key));
    let st: StepState;
    let extra = '';
    if (ids.length === 1) st = states[0]!;
    else {
      const done = states.filter((x) => x === 'done').length;
      st = states.some((x) => x === 'locked')
        ? 'locked'
        : done === states.length && states.length > 0
          ? 'done'
          : states.some((x) => x === 'done' || x === 'partial')
            ? 'partial'
            : states.includes('opened')
              ? 'opened'
              : 'none';
      if (st !== 'locked') extra = `, ${done} of ${states.length} done`;
    }
    return { step: s, state: st, label: `${name}, ${stepLabel(s)}${extra}: ${STEP_STATE_LABEL[st]}` };
  };
  let rows: (StepsRowVM & { last: number; done: number })[];
  if (f.mode === 'teams') {
    const teams = [...new Set(learners.map((l) => l.team))];
    rows = teams.map((t) => {
      const ms = learners.filter((l) => l.team === t);
      const ids = ms.map((l) => l.id);
      return {
        id: t,
        name: t,
        sub: `${ms.length} Learner${ms.length === 1 ? '' : 's'}`,
        learnerIds: ids,
        cells: steps.map((s) => cell(t, ids, s)),
        last: Math.max(0, ...ms.map((l) => l.lastActive)),
        done: sum(ms.map((l) => facts.get(l.id)!.stepsDone)) / Math.max(1, ms.length),
      };
    });
  } else {
    rows = learners.map((l) => ({
      id: l.id,
      name: l.name,
      sub: l.team,
      learnerIds: [l.id],
      cells: steps.map((s) => cell(l.name, [l.id], s)),
      last: l.lastActive,
      done: facts.get(l.id)!.stepsDone,
    }));
  }
  rows.sort((a, b) => (f.sort === 'name' ? a.name.localeCompare(b.name) : f.sort === 'progress' ? b.done - a.done || a.name.localeCompare(b.name) : b.last - a.last || a.name.localeCompare(b.name)));
  const open = new Set(m.weeks.filter((w) => w.open).map((w) => w.n));
  const columns = steps.map((s): StepsColumnVM => {
    if (!open.has(s.w) || !learners.length) return { step: s, pctDone: null };
    const n = learners.filter((l) => m.state(l.id, s.key) === 'done').length;
    return { step: s, pctDone: Math.round((n / learners.length) * 100) };
  });
  return {
    weeks: weeks.map((w) => ({ n: w.n, title: w.title, open: w.open, span: w.steps.length })).filter((w) => w.span > 0),
    columns,
    rows: rows.map(({ last: _l, done: _d, ...r }) => r),
    noneOpen: !m.weeks.some((w) => w.open && w.steps.length),
    noLearners: !m.learners.length,
  };
}

// ================================================================================================
// People (spec § 12.5)
// ================================================================================================

/** Where People was opened from: a tile, a chip, a % Done, a team's count. */
export type PeopleFilter =
  | { k: 'active' }
  | { k: 'quiet' }
  | { k: 'attention' }
  | { k: 'notdone'; step: string }
  | { k: 'never'; step: string }
  | { k: 'timeon'; step: string }
  | { k: 'surface'; surface: string };

export interface PeopleFilters {
  q: string;
  team: string | null;
  pf: PeopleFilter | null;
}
export const NO_PEOPLE_FILTERS: PeopleFilters = { q: '', team: null, pf: null };

export interface PeopleRowVM {
  learner: InsLearner;
  facts: LearnerFacts;
  /** D-282: active minutes in the range and since tracking started. */
  minIn: number;
  minTotal: number;
  /** D-283: how many of the things worth clicking (Never Clicked's rows) they have clicked, of how many. */
  clicked: number;
  things: number;
}

/** D-283: how many of the things worth clicking one learner has clicked. */
export function thingsClicked(m: InsightsModel, learnerId: string): number {
  const mine = m.clicks.filter((r) => r.userId === learnerId);
  return mine.length ? m.things.filter((t) => mine.some(t.match)).length : 0;
}

export interface PeopleVM {
  teams: string[];
  rows: PeopleRowVM[];
  /** The chips' counts, before a chip is applied. */
  quiet: number;
  attention: number;
}

/** A people filter's chip words, for one that is not a chip of its own ("Not Finished: Week 1, Step 2"). */
export function peopleFilterLabel(m: InsightsModel, pf: PeopleFilter | null): string | null {
  if (!pf) return null;
  const st = (key: string) => {
    const s = m.weeks.flatMap((w) => w.steps).find((x) => x.key === key);
    return s ? stepLabel(s) : key;
  };
  if (pf.k === 'active') return 'Active This Week';
  if (pf.k === 'notdone') return `Not Finished: ${st(pf.step)}`;
  if (pf.k === 'timeon') return `Time On ${st(pf.step)}`;
  if (pf.k === 'never') return `Never Opened ${st(pf.step)}`;
  if (pf.k === 'surface') return `Time On ${pf.surface}`;
  return null;
}

export function peopleMatches(m: InsightsModel, pf: PeopleFilter | null, l: InsLearner, f: LearnerFacts, extra: { timeOn?: (id: string, step: string) => boolean; surfaceOn?: (id: string, surface: string) => boolean } = {}): boolean {
  if (!pf) return true;
  // D-282: from active time in the range, unless a caller says otherwise.
  const inR = (r: InsightsTimeRow) => r.userId === l.id && r.day >= m.from && r.day <= m.to;
  const timeOn = extra.timeOn ?? ((_: string, step: string) => m.time.some((r) => inR(r) && r.surface === 'step' && `${r.moduleId}:${r.stepId}` === step));
  const surfaceOn = extra.surfaceOn ?? ((_: string, surface: string) => m.time.some((r) => inR(r) && SURFACE_LABEL[r.surface] === surface));
  switch (pf.k) {
    case 'active':
      return !f.quiet;
    case 'quiet':
      return f.quiet;
    case 'attention':
      return f.attention;
    case 'notdone':
      return m.state(l.id, pf.step) !== 'done';
    case 'never':
      return m.state(l.id, pf.step) === 'none';
    case 'timeon':
      return timeOn(l.id, pf.step);
    case 'surface':
      return surfaceOn(l.id, pf.surface);
  }
}

export function peopleVM(m: InsightsModel, f: PeopleFilters, extra: Parameters<typeof peopleMatches>[4] = {}): PeopleVM {
  const base = m.learners.filter((l) => findsLearner(l, f.q) && (!f.team || l.team === f.team)).map((l) => ({ learner: l, facts: learnerFacts(m, l), minIn: m.seconds(l.id, true) / 60, minTotal: m.seconds(l.id, false) / 60, clicked: thingsClicked(m, l.id), things: m.things.length }));
  return {
    teams: [...new Set(m.learners.map((l) => l.team))],
    rows: base.filter((r) => peopleMatches(m, f.pf, r.learner, r.facts, extra)).sort((a, b) => a.learner.lastActive - b.learner.lastActive || a.learner.name.localeCompare(b.learner.name)),
    quiet: base.filter((r) => r.facts.quiet).length,
    attention: base.filter((r) => r.facts.attention).length,
  };
}

// ================================================================================================
// Usage (spec § 12.8)
// ================================================================================================

export interface UsageFilters {
  q: string;
  team: string | null;
}
export const NO_USAGE_FILTERS: UsageFilters = { q: '', team: null };

export interface UsageRowVM {
  learner: InsLearner;
  signIns: number;
  joins: number;
  guideOpens: number;
  lessonPlays: number;
}

export interface UsageDayVM {
  day: string;
  signIns: number;
  lessonPlays: number;
}

export interface UsageVM {
  teams: string[];
  days: UsageDayVM[];
  rows: UsageRowVM[];
  /** Nothing at all in the range, for anyone. */
  none: boolean;
}

export function usageVM(m: InsightsModel, f: UsageFilters): UsageVM {
  const inRange = m.usage.filter((r) => r.day >= m.from && r.day <= m.to);
  const people = m.learners.filter((l) => findsLearner(l, f.q) && (!f.team || l.team === f.team));
  const ids = new Set(people.map((l) => l.id));
  const rows = people
    .map((l): UsageRowVM => {
      const rs = inRange.filter((r) => r.userId === l.id);
      return {
        learner: l,
        signIns: sum(rs.map((r) => r.signIns)),
        joins: sum(rs.map((r) => r.joins)),
        guideOpens: sum(rs.map((r) => r.guideOpens)),
        lessonPlays: sum(rs.map((r) => r.lessonPlays)),
      };
    })
    .sort((a, b) => a.signIns - b.signIns || (a.learner.lastSignIn ?? 0) - (b.learner.lastSignIn ?? 0) || a.learner.name.localeCompare(b.learner.name));
  const days = dayList(m.from, m.to).map((day): UsageDayVM => {
    const rs = inRange.filter((r) => r.day === day && ids.has(r.userId));
    return { day, signIns: sum(rs.map((r) => r.signIns)), lessonPlays: sum(rs.map((r) => r.lessonPlays)) };
  });
  const all = inRange.filter((r) => m.learners.some((l) => l.id === r.userId));
  return {
    teams: [...new Set(m.learners.map((l) => l.team))],
    days,
    rows,
    none: !sum(all.map((r) => r.signIns + r.joins + r.guideOpens + r.lessonPlays)),
  };
}

/** A day's bar's drawer: who signed in or played a lesson that day. */
export function usageDayVM(m: InsightsModel, day: string): { learner: InsLearner; signIns: number; lessonPlays: number }[] {
  return m.learners
    .map((l) => {
      const rs = m.usage.filter((r) => r.userId === l.id && r.day === day);
      return { learner: l, signIns: sum(rs.map((r) => r.signIns)), lessonPlays: sum(rs.map((r) => r.lessonPlays)) };
    })
    .filter((x) => x.signIns || x.lessonPlays)
    .sort((a, b) => b.signIns - a.signIns || b.lessonPlays - a.lessonPlays || a.learner.name.localeCompare(b.learner.name));
}

// ================================================================================================
// Never Clicked (spec § 12.6, D-280)
// ================================================================================================

/** The registry, expanded for the cohort: only what sits in an open week, or on no week. */
export function clickThings(db: Db, weeks: readonly InsWeek[], cohortId: string): ClickThing[] {
  const open = weeks.filter((w) => w.open);
  const weekOfModule = new Map(open.map((w) => [w.moduleId, w]));
  const has = (t: InsightTarget, r: InsightsClickRow) => t.events.includes(r.name);
  const out: ClickThing[] = [];
  const add = (t: InsightTarget, key: string, w: number | null, title: string, match: (r: InsightsClickRow) => boolean) =>
    out.push({ id: `${t.id}:${key}`, label: fillTarget(t.label, { n: w, title }), kind: t.kind, where: fillTarget(t.where, { n: w, title }), w, match: (r) => has(t, r) && match(r) });
  const resources = db.resources.filter((r) => r.status === 'published');
  const sessions = db.sessions
    .filter((x) => x.cohortId === cohortId)
    .map((x) => ({ x, w: weekOfModule.get(moduleForSession(db, x)?.id ?? '') ?? null }))
    .filter((y): y is { x: (typeof db.sessions)[number]; w: InsWeek } => y.w !== null)
    .sort((a, b) => a.x.start - b.x.start);
  for (const t of INSIGHT_TARGETS) {
    if (t.each === 'once') add(t, 'all', null, '', () => true);
    else if (t.each === 'transcript') {
      for (const w of open) {
        const m = db.modules.find((x) => x.id === w.moduleId);
        const i = (m?.checklist ?? []).findIndex((st) => (['claude', 'chatgpt'] as const).some((p) => blocksOf(st, p).some((b) => isVideo(b) && !b.tour && !!b.transcript)));
        if (i >= 0) add(t, w.moduleId, w.n, stepLabel({ w: w.n, s: i + 1 }), (r) => r.moduleId === w.moduleId);
      }
    } else if (t.each === 'files') {
      for (const w of open) if (db.modules.find((x) => x.id === w.moduleId)?.files.length) add(t, w.moduleId, w.n, '', (r) => r.moduleId === w.moduleId);
    } else if (t.each === 'kit') {
      for (const w of open)
        for (const res of resources.filter((r) => r.module === w.moduleId))
          add(t, res.id, w.n, res.title, (r) => (r.name === 'download_vault' ? r.target === res.id : r.target === res.title && (r.moduleId === null || r.moduleId === w.moduleId)));
    } else if (t.each === 'vault') {
      for (const res of resources.filter((r) => !r.module)) add(t, res.id, null, res.title, (r) => r.target === res.id);
    } else if (t.each === 'session') {
      for (const { x, w } of sessions) add(t, x.id, w.n, x.title, (r) => r.target === x.id || r.target === null);
    } else if (t.each === 'replay') {
      for (const { x, w } of sessions) if (x.replay === 'ready') add(t, x.id, w.n, x.title, (r) => r.target === x.id);
    }
  }
  return out;
}

export interface ClicksFilters {
  kind: InsightKind | null;
  week: number | null;
}
export const NO_CLICKS_FILTERS: ClicksFilters = { kind: null, week: null };

export interface ClickRowVM {
  thing: ClickThing;
  /** The counted learners who clicked it, and who never did. */
  clickedBy: InsLearner[];
  never: InsLearner[];
  n: number;
  /** Epoch ms; 0 for never. */
  first: number;
  last: number;
}

export interface ClicksVM {
  /** Anyone has clicked anything (else the before-tracking empty state). */
  any: boolean;
  rows: ClickRowVM[];
  /** The open weeks, for the Week filter. */
  weeks: number[];
}

/** One thing's row: who clicked it, who never did, and when. */
export function clickRow(m: InsightsModel, thing: ClickThing): ClickRowVM {
  const hits = m.clicks.filter(thing.match);
  const who = new Set(hits.map((r) => r.userId));
  return {
    thing,
    clickedBy: m.learners.filter((l) => who.has(l.id)),
    never: m.learners.filter((l) => !who.has(l.id)),
    n: m.learners.length,
    first: hits.length ? Math.min(...hits.map((r) => r.first)) : 0,
    last: hits.length ? Math.max(...hits.map((r) => r.last)) : 0,
  };
}

/** Never Clicked: the registry's rows, least used first (spec § 12.6). */
export function clicksVM(m: InsightsModel, f: ClicksFilters): ClicksVM {
  const rows = m.things
    .filter((t) => (f.kind === null || t.kind === f.kind) && (f.week === null || t.w === f.week))
    .map((t) => clickRow(m, t))
    .sort((a, b) => a.clickedBy.length - b.clickedBy.length);
  return { any: m.clicks.length > 0, rows, weeks: m.weeks.filter((w) => w.open).map((w) => w.n) };
}

/** A thing's drawer: the counted learners with Clicked or Never, the most recently active first. */
export function clickDrawer(m: InsightsModel, thingId: string, st: 'All' | 'Clicked' | 'Never'): { thing: ClickThing; rows: { learner: InsLearner; clicked: boolean }[] } | null {
  const thing = m.things.find((t) => t.id === thingId);
  if (!thing) return null;
  const r = clickRow(m, thing);
  const by = new Set(r.clickedBy.map((l) => l.id));
  const rows = m.learners
    .map((learner) => ({ learner, clicked: by.has(learner.id) }))
    .filter((x) => st === 'All' || (st === 'Clicked') === x.clicked)
    .sort((a, b) => b.learner.lastActive - a.learner.lastActive);
  return { thing, rows };
}
