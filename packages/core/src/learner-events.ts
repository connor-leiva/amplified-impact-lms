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
