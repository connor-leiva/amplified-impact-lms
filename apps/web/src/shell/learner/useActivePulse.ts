import { useEffect, useRef } from 'react';
import { INPUT_SAMPLE_MS, TimeTally } from '@ai/core';
import type { LearnerSurface, TimeKey } from '@ai/core';
import { learnerEvents } from './useLearnerEvents';
import type { EventQueue } from './useLearnerEvents';

// D-282 (Learner Insights, PR 5; spec § 7): the heartbeat. Active seconds, counted in the browser and sent with the
// events (`POST /api/learn/pulse`, one request carrying both), behind the same gate (spec § 8).
//
// ACTIVE: the tab is visible and in focus, and there was input in the last 90 seconds or a course video or replay's time
// moved in the last 30. The rules are core's (`isActive`, `TimeTally`); this file only feeds them once a second.
//
// LISTENERS: once, passive, in the capture phase: pointer down, key down, scroll (an inner panel's too), wheel, touch
// start, and pointer move at most once a second. `timeupdate` does not bubble, so a capture listener on the document
// hears every playing video without touching the players. Nothing is stored in the browser; a closed gate forgets all.

/** A surface that is not the page's own while it is open: the replay drawer. */
export const pulseSurface: { override: LearnerSurface | null } = { override: null };

/** While `active`, the heartbeat counts against `surface` instead of the page (spec § 7: Replay is a surface). */
export function usePulseSurface(surface: LearnerSurface, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    pulseSurface.override = surface;
    return () => {
      if (pulseSurface.override === surface) pulseSurface.override = null;
    };
  }, [surface, active]);
}

const INPUTS = ['pointerdown', 'keydown', 'scroll', 'wheel', 'touchstart'] as const;

/**
 * Starts counting into `queue` against `keyOf()`; returns the stop. Apart from React so the fake-timer tests drive it.
 */
export function startActivePulse(queue: EventQueue, keyOf: () => TimeKey, clock: () => number = () => Date.now()): () => void {
  const tally = new TimeTally();
  let lastInput = clock();
  let lastVideo = 0;
  let lastMove = 0;
  const onInput = () => {
    lastInput = clock();
  };
  const onMove = () => {
    const t = clock();
    if (t - lastMove < INPUT_SAMPLE_MS) return;
    lastMove = t;
    lastInput = t;
  };
  const onMedia = (e: Event) => {
    const el = e.target;
    if (el instanceof HTMLMediaElement && !el.paused) lastVideo = clock();
  };
  const opts: AddEventListenerOptions = { passive: true, capture: true };
  for (const n of INPUTS) window.addEventListener(n, onInput, opts);
  window.addEventListener('pointermove', onMove, opts);
  document.addEventListener('timeupdate', onMedia, opts);
  queue.collect = () => tally.take();
  const timer = window.setInterval(() => {
    const page = keyOf();
    const key: TimeKey = pulseSurface.override ? { surface: pulseSurface.override } : page;
    const state = { visible: document.visibilityState === 'visible', focused: document.hasFocus(), lastInput, lastVideo };
    if (tally.tick(clock(), state, key)) queue.flushDue();
  }, 1_000);
  return () => {
    window.clearInterval(timer);
    for (const n of INPUTS) window.removeEventListener(n, onInput, opts);
    window.removeEventListener('pointermove', onMove, opts);
    document.removeEventListener('timeupdate', onMedia, opts);
    if (queue.collect) queue.collect = null;
    tally.reset();
  };
}

/** Mounted once, by `useLearnerEvents` in the learner shell: counts while the gate is open. */
export function useActivePulse(on: boolean, key: TimeKey): void {
  const keyRef = useRef(key);
  keyRef.current = key;
  useEffect(() => {
    if (!on) return;
    return startActivePulse(learnerEvents, () => keyRef.current);
  }, [on]);
}
