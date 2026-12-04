import { VIDEO_FINISHED } from '@ai/core';
import type { WatchedSpan } from '@ai/core';
import { trackingOn } from '../../shell/learner/useLearnerEvents';

// D-281 (Learner Insights, PR 4; spec § 5.4): watching adds up across visits.
//
// The video players keep measuring this visit's watched spans as before. On their save cadence (every 10 seconds while
// playing, forced on pause, hidden, page hide and unmount) the spans go to `POST /api/learn/watch`, which unions them
// with every earlier visit's and answers the union's percent. The existing `saveVideoProgress` then gets
// max(this visit, the union), but only when that rose by a point or more, or on a forced save, so the checklist's
// auto-check (core, unchanged) crosses 90 percent when the union really does.
//
// Only where events are recorded (the learner shell's gate: a learner, http mode, no preview, no masquerade). Anywhere
// else, and whenever the request fails, the save is exactly what it was: this visit's percent, as the player measured it.

/** What a player hands its `onSave` (`VideoWatch`). `spans`, `durationS`, `visit` and `force` are D-281's. */
export interface WatchProgress {
  videoId: string;
  maxPct: number;
  lastPositionS: number;
  spans?: readonly WatchedSpan[];
  durationS?: number;
  /** One id per load of the video in a player. */
  visit?: string;
  /** A pause, a hidden tab, a page hide or an unmount. */
  force?: boolean;
}

export interface WatchBody {
  moduleId: string;
  videoId: string;
  durationS: number;
  spans: [number, number][];
  visit: string;
}
export type WatchPost = (body: WatchBody) => Promise<{ pct: number; completed: boolean }>;

const MAX_POSTED = 200;

export const postWatch: WatchPost = async (body) => {
  const res = await fetch('/api/learn/watch', {
    method: 'POST',
    credentials: 'same-origin',
    keepalive: true,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as { pct: number; completed: boolean };
};

/** A new visit's id. */
export const newVisit = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/**
 * The union's share as a fraction, never above what the server measured: its `pct` is rounded, so 89.6 percent reads
 * 90. Below the finish it is taken half a point down; at the finish (`completed`) it is at least `VIDEO_FINISHED`.
 */
export function serverFraction(r: { pct: number; completed: boolean }): number {
  const low = Math.max(0, Math.min(100, r.pct) - 0.5) / 100;
  return r.completed ? Math.max(low, VIDEO_FINISHED) : Math.min(low, VIDEO_FINISHED - 1e-6);
}

const visits = new Map<string, { sent: number; server: number }>();

/** Tests only. */
export const resetWatchSync = (): void => visits.clear();

/**
 * Saves one player's progress: through `/api/learn/watch` and then `save` with the larger share, or straight to `save`
 * as before when nothing is recorded here or the request fails.
 */
export function saveWatched(moduleId: string, p: WatchProgress, save: (maxPct: number, lastPositionS: number) => void, post: WatchPost = postWatch, on: () => boolean = trackingOn): void {
  if (!p.spans || !p.durationS || !p.visit || !on()) {
    save(p.maxPct, p.lastPositionS);
    return;
  }
  let st = visits.get(p.visit);
  if (!st) {
    if (visits.size > 100) visits.clear();
    visits.set(p.visit, (st = { sent: -1, server: 0 }));
  }
  const state = st;
  const report = (pct: number, force: boolean) => {
    if (!force && pct < state.sent + 0.01) return;
    state.sent = Math.max(state.sent, pct);
    save(pct, p.lastPositionS);
  };
  // A forced save goes now, with what is known: the page may be closing before the answer comes.
  if (p.force) report(Math.max(p.maxPct, state.server), true);
  const spans = p.spans.slice(-MAX_POSTED).map((s): [number, number] => [s.start, s.end]);
  post({ moduleId, videoId: p.videoId, durationS: p.durationS, spans, visit: p.visit }).then(
    (r) => {
      state.server = Math.max(state.server, serverFraction(r));
      report(Math.max(p.maxPct, state.server), false);
    },
    () => {
      // The fallback: the save as it always was.
      if (!p.force) save(p.maxPct, p.lastPositionS);
    },
  );
}
