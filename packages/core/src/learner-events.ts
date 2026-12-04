// Learner Insights (D-279, spec §§ 5.2, 6, 7, 9.1): the closed lists of what is recorded about a learner, and the pure
// rules that decide what of a browser's pulse the server keeps. Pure: no clock, no I/O. The API stamps the time; the
// browser's clock and arithmetic are never trusted (spec § 7, "Server guards").
//
// Adding an event or a surface is a one-line change here: the database checks only lengths (migration 0053), so no
// migration is needed.

/** Every event name `learner_events.name` may hold (spec § 6). */
export const LEARNER_EVENT_NAMES = [
  'page_view',
  'video_play',
  'video_complete',
  'transcript_open',
  'transcript_copy',
  'path_switch',
  'calendar_add',
  'kit_action',
  'replay_play',
  'tour_open',
  'download_vault',
  'download_module_file',
  'session_join',
  'skill_open',
] as const;
export type LearnerEventName = (typeof LEARNER_EVENT_NAMES)[number];

/** The names a browser may send through `POST /api/learn/pulse`. The rest are written by the server only. */
export const CLIENT_EVENT_NAMES = ['page_view', 'transcript_open', 'transcript_copy', 'path_switch', 'calendar_add', 'kit_action', 'replay_play', 'tour_open'] as const satisfies readonly LearnerEventName[];
export type ClientEventName = (typeof CLIENT_EVENT_NAMES)[number];

/** Where active time is spent (`learner_time.surface`). */
export const LEARNER_SURFACES = ['home', 'week', 'step', 'intake', 'stack', 'schedule', 'community', 'skills', 'skill', 'account', 'team', 'vault', 'hire', 'replay', 'other'] as const;
export type LearnerSurface = (typeof LEARNER_SURFACES)[number];

const isName = (v: unknown): v is LearnerEventName => typeof v === 'string' && (LEARNER_EVENT_NAMES as readonly string[]).includes(v);
const isClientName = (v: unknown): v is ClientEventName => typeof v === 'string' && (CLIENT_EVENT_NAMES as readonly string[]).includes(v);
const isSurface = (v: unknown): v is LearnerSurface => typeof v === 'string' && (LEARNER_SURFACES as readonly string[]).includes(v);

/** Five minutes: `learner_time.bucket` is the server's clock floored to this. */
export const BUCKET_MS = 300_000;
/** Floors `ms` to its five-minute bucket. */
export const timeBucketOf = (ms: number): number => Math.floor(ms / BUCKET_MS) * BUCKET_MS;

/** Two active buckets further apart than this are two visits (display only; nothing stores a session id). */
export const SESSION_GAP_MS = 30 * 60_000;

/** Spec § 7's server guards. */
export const PULSE_LIMITS = {
  /** Time items per request. */
  timeItems: 8,
  /** Events per request. */
  events: 20,
  /** Seconds one time item may carry. */
  itemSeconds: 120,
  /** Seconds one learner may add per rolling real minute (kept per process by the API). */
  perMinute: 150,
  /** A five-minute bucket holds at most this many seconds per key. */
  bucketSeconds: 300,
  /** `learner_events.data`'s stored size, in bytes (the column's CHECK). */
  dataBytes: 1024,
  target: 200,
  route: 120,
  /** A module or step id. */
  id: 80,
} as const;

/** One event as the writer stores it. The server adds `at`, `day`, `team_id` and `cohort_id`. */
export interface LearnerEvent {
  name: LearnerEventName;
  moduleId?: string | null;
  stepId?: string | null;
  target?: string | null;
  route?: string | null;
  data?: Record<string, unknown> | null;
}

/** One time item as the writer stores it (`learner_time`, before the bucket is added). */
export interface PulseTime {
  moduleId: string;
  stepId: string;
  surface: LearnerSurface;
  sec: number;
  watching: number;
}

/** `POST /api/learn/pulse`'s body, as a browser sends it (spec § 9.1). Nothing in it is trusted. */
export interface PulseBody {
  time?: { m?: string; s?: string; surface: string; sec: number; w: number }[];
  events?: { name: string; m?: string; s?: string; target?: string; route?: string; data?: Record<string, unknown> }[];
}

/** What `validatePulse` keeps, and how many items it dropped (logged, never an error). */
export interface ValidPulse {
  time: PulseTime[];
  events: LearnerEvent[];
  dropped: number;
}

/** What `validatePulse` needs to know about the course: whether a module id is a real one. */
export interface PulseContext {
  knownModule: (moduleId: string) => boolean;
}

const str = (v: unknown, max: number): string | null | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || v.length > max) return null;
  return v;
};

/** A route template: a path that starts with "/", with no query, fragment or scheme. Never a raw URL. */
export const isRouteTemplate = (v: string): boolean => v.startsWith('/') && !/[?#\s]/.test(v) && !v.startsWith('//');

/** A small, flat-ish JSON object under `PULSE_LIMITS.dataBytes`, or null for anything else. */
function smallData(v: unknown): Record<string, unknown> | null | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'object' || Array.isArray(v)) return null;
  let json: string;
  try {
    json = JSON.stringify(v);
  } catch {
    return null;
  }
  // The column's CHECK measures the stored jsonb; half the cap on the text keeps well clear of it.
  return json.length <= PULSE_LIMITS.dataBytes / 2 ? (v as Record<string, unknown>) : null;
}

/** Clamps a count of seconds to a whole number in [0, max]. Not a number reads 0. */
const clampSec = (v: unknown, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);

/**
 * Spec §§ 6, 7 and 9.1: what the server keeps of a browser's pulse. Unknown names, server-only names, over-long fields,
 * unknown modules and anything past the per-request counts are dropped (and counted). `sec` is clamped to 120, `w` to
 * `sec`; a zero-second item is dropped. Pure and total: any input gives an answer, never a throw.
 */
export function validatePulse(body: unknown, ctx: PulseContext): ValidPulse {
  const out: ValidPulse = { time: [], events: [], dropped: 0 };
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const time = Array.isArray(b.time) ? b.time : [];
  const events = Array.isArray(b.events) ? b.events : [];

  time.forEach((raw, i) => {
    const t = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const m = str(t.m, PULSE_LIMITS.id);
    const s = str(t.s, PULSE_LIMITS.id);
    const sec = clampSec(t.sec, PULSE_LIMITS.itemSeconds);
    if (i >= PULSE_LIMITS.timeItems || !isSurface(t.surface) || m === null || s === null || sec < 1 || (m && !ctx.knownModule(m))) {
      out.dropped++;
      return;
    }
    out.time.push({ moduleId: m ?? '', stepId: m ? (s ?? '') : '', surface: t.surface, sec, watching: clampSec(t.w, sec) });
  });

  events.forEach((raw, i) => {
    const e = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const m = str(e.m, PULSE_LIMITS.id);
    const s = str(e.s, PULSE_LIMITS.id);
    const target = str(e.target, PULSE_LIMITS.target);
    const route = str(e.route, PULSE_LIMITS.route);
    const data = smallData(e.data);
    if (
      i >= PULSE_LIMITS.events ||
      !isClientName(e.name) ||
      m === null ||
      s === null ||
      target === null ||
      route === null ||
      data === null ||
      (route && !isRouteTemplate(route)) ||
      (m && !ctx.knownModule(m))
    ) {
      out.dropped++;
      return;
    }
    out.events.push({ name: e.name, moduleId: m ?? null, stepId: m ? (s ?? null) : null, target: target ?? null, route: route ?? null, data: data ?? null });
  });

  return out;
}

/** A server-side event, checked the same way: a known name and fields within the column limits. Null drops it. */
export function validateEvent(e: LearnerEvent): LearnerEvent | null {
  if (!isName(e.name)) return null;
  const m = str(e.moduleId, PULSE_LIMITS.id);
  const s = str(e.stepId, PULSE_LIMITS.id);
  const target = str(e.target, PULSE_LIMITS.target);
  const route = str(e.route, PULSE_LIMITS.route);
  const data = smallData(e.data);
  if (m === null || s === null || target === null || route === null || data === null || (route && !isRouteTemplate(route))) return null;
  return { name: e.name, moduleId: m ?? null, stepId: s ?? null, target: target ?? null, route: route ?? null, data: data ?? null };
}

/**
 * Spec § 7: a learner's accepted seconds per rolling real minute. Given the seconds already accepted in the last minute
 * (`recent`, oldest first, as `[atMs, sec]`), what may be added now. Pure; the API keeps the map per process.
 */
export function minuteAllowance(recent: readonly (readonly [number, number])[], now: number): number {
  const used = recent.filter(([at]) => now - at < 60_000).reduce((n, [, sec]) => n + sec, 0);
  return Math.max(0, PULSE_LIMITS.perMinute - used);
}

// ------------------------------------------------------------------------------------------------
// D-280 (Learner Insights, PR 3): a learner page's route template, surface, week and step, from its path. Pure, so the
// browser's `page_view` and the heartbeat's key (PR 5) read it the same way. Never a raw URL: the template only.
// ------------------------------------------------------------------------------------------------

export interface LearnerPage {
  /** The route template, as `learnerRoutes` declares it: `/learn/week/:week/step/:step`. */
  route: string;
  surface: LearnerSurface;
  /** The week number in the path, when there is one. */
  week: number | null;
  /** The step number in the path (1 upward), when there is one. */
  step: number | null;
}

const PAGES: readonly [RegExp, string, LearnerSurface][] = [
  [/^\/learn\/?$/, '/learn', 'home'],
  [/^\/learn\/week\/(\d{1,2})\/step\/(\d{1,2})\/?$/, '/learn/week/:week/step/:step', 'step'],
  [/^\/learn\/week\/(\d{1,2})\/intake\/?$/, '/learn/week/:week/intake', 'intake'],
  [/^\/learn\/week\/(\d{1,2})\/stack\/?$/, '/learn/week/:week/stack', 'stack'],
  [/^\/learn\/week\/(\d{1,2})\/?$/, '/learn/week/:week', 'week'],
  [/^\/learn\/schedule\/?$/, '/learn/schedule', 'schedule'],
  [/^\/learn\/community\/[^/]+\/?$/, '/learn/community/:id', 'community'],
  [/^\/learn\/community\/?$/, '/learn/community', 'community'],
  [/^\/learn\/skills\/[^/]+\/?$/, '/learn/skills/:slug', 'skill'],
  [/^\/learn\/skills\/?$/, '/learn/skills', 'skills'],
  [/^\/learn\/account\/?$/, '/learn/account', 'account'],
  [/^\/learn\/team\/?$/, '/learn/team', 'team'],
  [/^\/learn\/vault\/?$/, '/learn/vault', 'vault'],
  [/^\/learn\/employees\/[^/]+\/?$/, '/learn/employees/:id', 'hire'],
];

/** The learner page at `pathname` (no query, no hash), or null for anything outside `/learn`. */
export function pageViewOf(pathname: string): LearnerPage | null {
  for (const [re, route, surface] of PAGES) {
    const m = re.exec(pathname);
    if (!m) continue;
    const week = route.includes(':week') ? Number(m[1]) : null;
    const step = route.includes(':step') ? Number(m[2]) : null;
    return { route, surface, week, step: step && step > 0 ? step : null };
  }
  return pathname === '/learn' || pathname.startsWith('/learn/') ? { route: '/learn/*', surface: 'other', week: null, step: null } : null;
}

/** Spec § 6: the same page within this long is one view. */
export const PAGE_VIEW_DEDUPE_MS = 30_000;
/** Spec § 7: the browser's queue holds at most this many items; the oldest go first. */
export const CLIENT_QUEUE_MAX = 50;
/** Spec § 7: the browser sends what it has this often. */
export const FLUSH_MS = 60_000;

// ================================================================================================
// D-280 (spec § 12.6): the things worth clicking, for Cohort › Insights › Never Clicked
// ================================================================================================

/** The Kind column's words (spec § 12.6). */
export const INSIGHT_KINDS = ['Download', 'Transcript', 'Calendar', 'Path Toggle', 'Kit', 'Replay', 'Skill Guide', 'Tour'] as const;
export type InsightKind = (typeof INSIGHT_KINDS)[number];

/**
 * How one registry entry becomes rows. `once`: one row. `transcript`: each open week with a transcript, at its first
 * step that has one. `files`: each open week with files. `kit`: each Kit item of an open week (its published
 * resources). `vault`: each published Vault resource on no week. `session`: each session of an open week. `replay`:
 * each session of an open week with a ready replay.
 */
export type InsightEach = 'once' | 'transcript' | 'files' | 'kit' | 'vault' | 'session' | 'replay';

/**
 * One thing worth clicking. `label` and `where` may hold `{n}` (the week) and `{title}` (the item's title, the step's
 * place for a transcript). An event counts for a row when its name is in `events` and it names the row: the week's
 * module for `transcript` and `files`, the resource (its id, or its title for a Kit click) for `kit` and `vault`, the
 * session for `session` and `replay` (an Add All, with no session, counts for every session). `once` takes any.
 */
export interface InsightTarget {
  id: string;
  label: string;
  kind: InsightKind;
  where: string;
  each: InsightEach;
  events: readonly LearnerEventName[];
}

/** The registry (spec § 12.6). Adding a thing worth clicking is one line here. */
export const INSIGHT_TARGETS: readonly InsightTarget[] = [
  { id: 'transcript', label: 'Transcript', kind: 'Transcript', where: '{title}', each: 'transcript', events: ['transcript_open', 'transcript_copy'] },
  { id: 'path', label: 'Path Toggle', kind: 'Path Toggle', where: 'Every Step Page', each: 'once', events: ['path_switch'] },
  { id: 'kit', label: '{title}', kind: 'Kit', where: 'Week {n}, Kit', each: 'kit', events: ['kit_action', 'download_vault'] },
  { id: 'files', label: 'Week {n} Files', kind: 'Download', where: 'Week {n}, Week Page', each: 'files', events: ['download_module_file'] },
  { id: 'vault', label: '{title}', kind: 'Download', where: 'Resource Vault', each: 'vault', events: ['download_vault'] },
  { id: 'calendar', label: '{title}', kind: 'Calendar', where: 'Week {n}, Schedule', each: 'session', events: ['calendar_add'] },
  { id: 'replay', label: '{title}', kind: 'Replay', where: 'Week {n}, Schedule', each: 'replay', events: ['replay_play'] },
  { id: 'skills', label: 'Skill Guides', kind: 'Skill Guide', where: 'Skills Page', each: 'once', events: ['skill_open'] },
  { id: 'tour', label: 'LMS Tour', kind: 'Tour', where: 'First Sign-In', each: 'once', events: ['tour_open'] },
];

/** A registry template filled in. */
export const fillTarget = (t: string, v: { n?: number | null; title?: string }): string =>
  t.replace('{n}', v.n == null ? '' : String(v.n)).replace('{title}', v.title ?? '');

// ================================================================================================
// D-282 (Learner Insights, PR 5; spec § 7): the heartbeat's rules. Pure, so the browser's `useActivePulse` only feeds
// them the page's state each second and the tests drive them with a fake clock.
// ================================================================================================

/** No input for this long and the learner is idle: counting stops at once and nothing is back-filled. */
export const IDLE_MS = 90_000;
/** A course video or replay whose time moved this recently keeps the learner active without input. */
export const VIDEO_FRESH_MS = 30_000;
/** A counted second is a watching second when a video's time moved this recently (it moves several times a second). */
export const WATCHING_FRESH_MS = 3_000;
/** A page change flushes at once when the page it left holds more than this many seconds. */
export const KEY_FLUSH_SEC = 10;
/** Pointer moves are noted at most once a second. */
export const INPUT_SAMPLE_MS = 1_000;

/** What the browser knows each second. */
export interface ActivityState {
  visible: boolean;
  focused: boolean;
  /** The last input, epoch ms (pointer, key, scroll, wheel, touch). */
  lastInput: number;
  /** The last time a course video or replay's time moved, epoch ms; 0 for never. */
  lastVideo: number;
}

/** Spec § 7: visible, in focus, and input in the last 90 seconds or a video moving in the last 30. */
export function isActive(a: ActivityState, now: number): boolean {
  if (!a.visible || !a.focused) return false;
  return now - a.lastInput < IDLE_MS || (a.lastVideo > 0 && now - a.lastVideo < VIDEO_FRESH_MS);
}

/** What the seconds are counted against: the page's surface, and its module and step when it has them. */
export interface TimeKey {
  surface: LearnerSurface;
  m?: string;
  s?: string;
}

/** One time item as the browser sends it (`PulseBody.time`). */
export interface TimeItem {
  surface: LearnerSurface;
  m?: string;
  s?: string;
  sec: number;
  w: number;
}

const sameKey = (a: TimeKey, b: TimeKey): boolean => a.surface === b.surface && (a.m ?? '') === (b.m ?? '') && (a.s ?? '') === (b.s ?? '');

/**
 * The browser's tally of active seconds (spec § 7). `tick` adds one second to the current key while active; a new key
 * closes the old one, and asks for a flush when it held more than 10 seconds. `take` hands over at most 8 items (the
 * route's cap) and keeps the rest. At most 50 items wait (the oldest dropped), and no item holds more than 120 seconds.
 */
export class TimeTally {
  private cur: TimeItem | null = null;
  private pending: TimeItem[] = [];

  /** The seconds waiting, the current key's included. */
  get seconds(): number {
    return this.pending.reduce((n, t) => n + t.sec, 0) + (this.cur?.sec ?? 0);
  }

  /** One second of the page's life. Returns true when the caller should flush now (a page change after 10 seconds). */
  tick(now: number, a: ActivityState, key: TimeKey): boolean {
    let flush = false;
    if (this.cur && !sameKey(this.cur, key)) {
      flush = this.cur.sec > KEY_FLUSH_SEC;
      this.close();
    }
    if (!isActive(a, now)) return flush;
    if (!this.cur) this.cur = { ...key, sec: 0, w: 0 };
    this.cur.sec += 1;
    if (a.lastVideo > 0 && now - a.lastVideo < WATCHING_FRESH_MS) this.cur.w += 1;
    if (this.cur.sec >= PULSE_LIMITS.itemSeconds) this.close();
    return flush;
  }

  /** At most `max` items, the current key's seconds included; the rest wait for the next flush. */
  take(max: number = PULSE_LIMITS.timeItems): TimeItem[] {
    this.close();
    return this.pending.splice(0, max);
  }

  /** Forget everything (the gate closed). */
  reset(): void {
    this.cur = null;
    this.pending = [];
  }

  private close(): void {
    const c = this.cur;
    this.cur = null;
    if (!c || c.sec < 1) return;
    const last = this.pending[this.pending.length - 1];
    if (last && sameKey(last, c) && last.sec + c.sec <= PULSE_LIMITS.itemSeconds) {
      last.sec += c.sec;
      last.w += c.w;
    } else this.pending.push(c);
    if (this.pending.length > CLIENT_QUEUE_MAX) this.pending.splice(0, this.pending.length - CLIENT_QUEUE_MAX);
  }
}

/** The By Surface table's rows (spec § 12.4), in the mockup's order. */
export const SURFACE_LABELS = ['Step', 'Week Page', 'Schedule', 'Kit', 'Vault', 'Skills', 'Community', 'Replay', 'Team', 'Account', 'Other'] as const;
export type SurfaceLabel = (typeof SURFACE_LABELS)[number];

/**
 * A stored surface's row. A Week 0 intake or stack page is step work; the course home and an AI Employee's page are
 * Other. The Kit sits on the week page, so its time is the week page's (the row stays, as the mockup draws it).
 */
export const SURFACE_LABEL: Readonly<Record<LearnerSurface, SurfaceLabel>> = {
  step: 'Step',
  intake: 'Step',
  stack: 'Step',
  week: 'Week Page',
  schedule: 'Schedule',
  vault: 'Vault',
  skills: 'Skills',
  skill: 'Skills',
  community: 'Community',
  replay: 'Replay',
  team: 'Team',
  account: 'Account',
  home: 'Other',
  hire: 'Other',
  other: 'Other',
};
export const isSurfaceLabel = (v: unknown): v is SurfaceLabel => typeof v === 'string' && (SURFACE_LABELS as readonly string[]).includes(v);
