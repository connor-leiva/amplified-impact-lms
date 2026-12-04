// D-283 (Learner Insights, PR 6; spec § 12.7): one learner's timeline. Pure. Two halves:
//
// `timelineRows` (the API's): the learner's raw rows from every source (learner_events, learner_time, video_watch,
// checklist_state, submissions and usage_daily's sign-ins) merged newest first, page views kept once a
// day a step, active-time buckets collapsed into runs within a visit (`SESSION_GAP_MS`), and cut into pages of 100.
//
// `timelineVM` (the screen's): each row's words from the snapshot (step, check, video and session titles), its week,
// and the days it falls in (program days, America/Chicago), filtered by the drawer's chips and week.
//
// Apart from the barrel (`@ai/core/cohort-insights-timeline`), like `cohort-insights-time`: only the admin reads it.

import { adminStamp } from './console-view';
import { programDay, programDayStart } from './console-usage';
import { dayLong, stepLabel } from './cohort-insights';
import type { InsightsModel, InsightsWatchRow } from './cohort-insights';
import { BUCKET_MS, SESSION_GAP_MS, SURFACE_LABEL } from './learner-events';
import type { LearnerEventName, LearnerSurface } from './learner-events';
import type { CheckBlock, PathBlock, VideoBlock } from './course-types';
import type { Db, Step } from './types';

/** What a timeline item is, for the chips (spec § 12.7). */
export type TimelineKind = 'sign' | 'open' | 'watch' | 'finish' | 'check' | 'turn' | 'click' | 'join' | 'time';

/** The drawer's chips and the kinds each shows (the mockup's `INS_CHIPS`). Sign-ins show only with no chip on. */
export const TIMELINE_CHIPS = [
  ['Watching', ['watch', 'finish']],
  ['Clicks', ['click', 'join']],
  ['Steps', ['open', 'check', 'turn']],
  ['Time', ['time']],
] as const satisfies readonly (readonly [string, readonly TimelineKind[]])[];
export type TimelineChip = (typeof TIMELINE_CHIPS)[number][0];

/** One row as the API sends it: what happened and when, with the ids the screen turns into words. */
export interface TimelineRow {
  at: number;
  kind: TimelineKind;
  /** The event's name, or the source for rows that are not events. */
  name: LearnerEventName | 'sign_in' | 'watch' | 'check' | 'turn_in' | 'time';
  moduleId: string | null;
  stepId: string | null;
  target: string | null;
  data: Record<string, unknown> | null;
  /** Seconds (time), sign-ins that day (sign_in), watched seconds (watch). */
  n?: number;
  /** A sign-in with only its day recorded (`usage_daily`): drawn with no time. */
  dayOnly?: boolean;
}

/** `GET /api/console/insights/user/:userId/timeline?before=` (D-283). */
export interface InsightsTimeline {
  userId: string;
  rows: TimelineRow[];
  /** Pass as `before` for the next 100, or null when there are no more. */
  next: number | null;
}

/** Everything the API reads for one learner, before `before`. */
export interface TimelineSources {
  events: { at: number; name: LearnerEventName; moduleId: string | null; stepId: string | null; target: string | null; data: Record<string, unknown> | null }[];
  time: { bucket: number; moduleId: string; stepId: string; surface: LearnerSurface; seconds: number }[];
  watch: Pick<InsightsWatchRow, 'moduleId' | 'videoId' | 'watchedS' | 'durationS' | 'visits' | 'lastAt' | 'completedAt'>[];
  checks: { at: number; moduleId: string; stepId: string; itemId: string }[];
  turnIns: { at: number; moduleId: string; kind: string }[];
  signIns: { day: string; count: number }[];
  lastSignIn: number | null;
}

export const TIMELINE_PAGE = 100;

const CLICK_NAMES: ReadonlySet<LearnerEventName> = new Set(['transcript_open', 'transcript_copy', 'path_switch', 'calendar_add', 'kit_action', 'replay_play', 'tour_open', 'download_vault', 'download_module_file', 'skill_open']);

/** Active-time buckets, collapsed: one row per key per visit (two buckets over 30 minutes apart are two visits). */
export function timeRuns(buckets: TimelineSources['time']): TimelineRow[] {
  const sorted = [...buckets].sort((a, b) => a.bucket - b.bucket);
  const out: TimelineRow[] = [];
  let visit = new Map<string, TimelineRow>();
  let lastEnd = Number.NEGATIVE_INFINITY;
  for (const b of sorted) {
    if (b.bucket - lastEnd > SESSION_GAP_MS) visit = new Map();
    lastEnd = Math.max(lastEnd, b.bucket + BUCKET_MS);
    const k = `${b.moduleId}\n${b.stepId}\n${b.surface}`;
    const run = visit.get(k);
    if (run) {
      run.n = (run.n ?? 0) + b.seconds;
      run.at = b.bucket + BUCKET_MS;
    } else {
      const r: TimelineRow = { at: b.bucket + BUCKET_MS, kind: 'time', name: 'time', moduleId: b.moduleId || null, stepId: b.stepId || null, target: b.surface, data: null, n: b.seconds };
      visit.set(k, r);
      out.push(r);
    }
  }
  // Under half a minute reads "0 Min": left out.
  return out.filter((r) => (r.n ?? 0) >= 30);
}

/** Every source merged, newest first, before `before`, cut to a page. */
export function timelineRows(userId: string, src: TimelineSources, before: number = Number.POSITIVE_INFINITY, limit: number = TIMELINE_PAGE): InsightsTimeline {
  const rows: TimelineRow[] = [];
  const seenOpen = new Set<string>();
  // Oldest first, so a page view kept for a day is that day's first.
  for (const e of [...src.events].sort((a, b) => a.at - b.at)) {
    if (e.name === 'page_view') {
      if (!e.moduleId || !e.stepId) continue;
      const k = `${programDay(e.at)}\n${e.moduleId}:${e.stepId}`;
      if (seenOpen.has(k)) continue;
      seenOpen.add(k);
      rows.push({ at: e.at, kind: 'open', name: e.name, moduleId: e.moduleId, stepId: e.stepId, target: null, data: null });
    } else if (e.name === 'video_complete') rows.push({ ...e, kind: 'finish' });
    else if (e.name === 'session_join') rows.push({ ...e, kind: 'join' });
    else if (CLICK_NAMES.has(e.name)) rows.push({ ...e, kind: 'click' });
    // video_play is a visit; the watch row below says how far.
  }
  for (const w of src.watch)
    rows.push({ at: w.lastAt, kind: 'watch', name: 'watch', moduleId: w.moduleId, stepId: null, target: w.videoId, data: { visits: w.visits, pct: w.durationS > 0 ? Math.min(100, Math.round((w.watchedS / w.durationS) * 100)) : 0 }, n: w.watchedS });
  for (const c of src.checks) rows.push({ at: c.at, kind: 'check', name: 'check', moduleId: c.moduleId, stepId: c.stepId, target: c.itemId, data: null });
  for (const t of src.turnIns) rows.push({ at: t.at, kind: 'turn', name: 'turn_in', moduleId: t.moduleId, stepId: null, target: t.kind, data: null });
  rows.push(...timeRuns(src.time));
  const lastDay = src.lastSignIn ? programDay(src.lastSignIn) : null;
  for (const s of src.signIns) {
    if (s.count < 1) continue;
    const exact = s.day === lastDay;
    rows.push({ at: exact ? src.lastSignIn! : programDayStart(s.day), kind: 'sign', name: 'sign_in', moduleId: null, stepId: null, target: null, data: null, n: s.count, ...(exact ? {} : { dayOnly: true }) });
  }
  const page = rows.filter((r) => r.at < before).sort((a, b) => b.at - a.at || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
  // The cursor is exclusive, so a page never ends inside a run of rows at one instant.
  let end = Math.min(limit, page.length);
  while (end < page.length && page[end]!.at === page[end - 1]!.at) end++;
  const out = page.slice(0, end);
  return { userId, rows: out, next: end < page.length ? out[out.length - 1]!.at : null };
}

// ------------------------------------------------------------------------------------------------
// The screen's words
// ------------------------------------------------------------------------------------------------

export interface TimelineItemVM {
  key: string;
  kind: TimelineKind;
  text: string;
  /** "18 min", or the video or file: after a dot, muted. */
  extra: string | null;
  /** The MT / CT stamp, or null when only the day is recorded (a sign-in before the last). */
  when: string | null;
  week: number | null;
  /** `moduleId:stepId`, when the item is on a step. */
  stepKey: string | null;
  day: string;
}

export interface TimelineDayVM {
  day: string;
  label: string;
  items: TimelineItemVM[];
}


/** The step whose upload block takes this kind of turn-in. */
function turnInStep(db: Db, moduleId: string | null, kind: string | null): string | null {
  const mod = db.modules.find((x) => x.id === moduleId);
  const st = mod?.checklist.find((x) => [...(x.paths?.claude?.blocks ?? []), ...(x.paths?.chatgpt?.blocks ?? [])].some((b) => b.type === 'check' && b.action?.type === 'upload' && b.action.kind === kind));
  return st?.id ?? null;
}

/** One row in words (spec § 12.7's item copy). */
export function timelineItem(db: Db, m: InsightsModel, r: TimelineRow, i: number): TimelineItemVM {
  const week = m.weeks.find((w) => w.moduleId === r.moduleId) ?? null;
  // A module outside the cohort's run (or one whose week is not open yet) still has its own week, steps and videos.
  const mod = db.modules.find((x) => x.id === r.moduleId) ?? null;
  const n = week?.n ?? mod?.course?.week ?? null;
  const blocksOf = (st: Step): PathBlock[] => [...(st.paths?.claude?.blocks ?? []), ...(st.paths?.chatgpt?.blocks ?? [])];
  const inMod = r.target && mod ? (mod.checklist.find((st) => blocksOf(st).some((b) => b.type === 'video' && b.id === r.target)) ?? null) : null;
  const video = r.target && (r.kind === 'watch' || r.kind === 'finish' || r.name.startsWith('transcript')) ? (m.videos.find((v) => v.moduleId === r.moduleId && v.videoId === r.target) ?? null) : null;
  const videoTitle = video?.title ?? (inMod ? (blocksOf(inMod).find((b): b is VideoBlock => b.type === 'video' && b.id === r.target)?.title ?? null) : null);
  // A turn-in is on the step with its upload; a video's items on the video's step.
  const stepId = r.stepId ?? (r.name === 'turn_in' ? turnInStep(db, r.moduleId, r.target) : video ? video.stepKey.split(':')[1]! : (inMod?.id ?? null));
  const step = week && stepId ? (week.steps.find((s) => s.stepId === stepId) ?? null) : null;
  const sIdx = mod && stepId ? mod.checklist.findIndex((x) => x.id === stepId) : -1;
  const where = step ? stepLabel(step) : n !== null && sIdx >= 0 ? `Week ${n}, Step ${sIdx + 1}` : n !== null ? `Week ${n}` : null;
  const session = (id: string | null) => (id ? (db.sessions.find((s) => s.id === id)?.title ?? null) : null);
  const d = r.data ?? {};
  let text: string;
  let extra: string | null = null;
  switch (r.name) {
    case 'sign_in':
      text = 'Signed In';
      break;
    case 'page_view':
      text = `Opened ${where ?? 'A Step'}`;
      break;
    case 'watch':
      text = `Watched ${String(d.pct ?? 0)} Percent Of ${videoTitle ?? 'A Video'}`;
      extra = `${Math.max(1, Math.round((r.n ?? 0) / 60))} min`;
      break;
    case 'video_complete':
      text = `Finished ${videoTitle ?? 'A Video'}`;
      break;
    case 'check': {
      const st = mod?.checklist.find((s) => s.id === r.stepId);
      const blocks = st ? blocksOf(st) : [];
      const item = blocks.find((b): b is CheckBlock => b.type === 'check' && b.id === r.target);
      text = `Checked ${item?.title ?? 'An Item'}`;
      break;
    }
    case 'turn_in':
      text = `Turned In ${where ?? 'A Step'}`;
      break;
    case 'time': {
      const surface = (r.target ?? 'other') as LearnerSurface;
      const on = surface === 'step' && where ? where : SURFACE_LABEL[surface] === 'Step' ? (where ?? 'A Step') : SURFACE_LABEL[surface];
      text = `Active ${Math.max(1, Math.round((r.n ?? 0) / 60))} Min On ${on}`;
      break;
    }
    case 'path_switch':
      text = `Switched To ${d.to === 'chatgpt' ? 'ChatGPT' : 'Claude'} Path`;
      break;
    case 'transcript_open':
      text = 'Opened Transcript';
      extra = videoTitle;
      break;
    case 'transcript_copy':
      text = 'Copied Transcript';
      extra = videoTitle;
      break;
    case 'calendar_add':
      text = d.how === 'all' ? 'Added All Sessions To Calendar' : `Added ${session(r.target) ?? 'A Session'} To Calendar`;
      break;
    case 'session_join':
      text = `Joined ${session(r.target) ?? 'A Session'}`;
      break;
    case 'replay_play':
      text = `Played ${session(r.target) ?? 'A Session'} Replay`;
      break;
    case 'kit_action':
      text = `Downloaded ${r.target ?? 'A File'}`;
      break;
    case 'download_vault':
      text = `Downloaded ${db.resources.find((x) => x.id === r.target)?.title ?? 'A File'}`;
      break;
    case 'download_module_file':
      text = `Downloaded ${r.target ?? 'A File'}`;
      break;
    case 'skill_open':
      text = 'Opened Skill Guides';
      break;
    case 'tour_open':
      text = 'Opened LMS Tour';
      break;
    default:
      text = 'Did Something';
  }
  const day = programDay(r.at);
  return { key: `${r.at}:${r.name}:${r.moduleId ?? ''}:${r.stepId ?? ''}:${r.target ?? ''}:${i}`, kind: r.kind, text, extra: extra || null, when: r.dayOnly ? null : adminStamp(r.at), week: n, stepKey: step?.key ?? (r.moduleId && stepId ? `${r.moduleId}:${stepId}` : null), day };
}

export interface TimelineFilters {
  chips: readonly TimelineChip[];
  week: number | null;
}
export const NO_TIMELINE_FILTERS: TimelineFilters = { chips: [], week: null };

export interface TimelineVM {
  days: TimelineDayVM[];
  /** Items before the filters. */
  total: number;
  shown: number;
  /** The step the drawer was opened at has items. */
  atHasItems: boolean;
}

/** The rows in words, filtered by chips and week, grouped by program day, newest first. */
export function timelineVM(db: Db, m: InsightsModel, rows: readonly TimelineRow[], f: TimelineFilters, at: string | null = null): TimelineVM {
  const items = rows.map((r, i) => timelineItem(db, m, r, i));
  const kinds = new Set<TimelineKind>(TIMELINE_CHIPS.filter(([c]) => f.chips.includes(c)).flatMap(([, ks]) => ks));
  const shown = items.filter((x) => (!kinds.size || kinds.has(x.kind)) && (f.week === null || x.week === f.week));
  const days: TimelineDayVM[] = [];
  for (const x of shown) {
    const g = days[days.length - 1];
    if (g && g.day === x.day) g.items.push(x);
    else days.push({ day: x.day, label: dayLong(x.day), items: [x] });
  }
  return { days, total: items.length, shown: shown.length, atHasItems: at !== null && items.some((x) => x.stepKey === at) };
}
