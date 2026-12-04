// D-282 (spec §§ 7, 10): the heartbeat in a page, with fake timers: idle, hidden, a playing video, a page change, one
// request carrying time and events, and the request budget over a simulated hour.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FLUSH_MS, IDLE_MS } from '@ai/core';
import type { TimeItem, TimeKey } from '@ai/core';
import { pulseSurface, startActivePulse } from './useActivePulse';
import { EventQueue } from './useLearnerEvents';
import type { QueuedEvent } from './useLearnerEvents';

type Body = { events?: QueuedEvent[]; time?: TimeItem[] };
const STEP: TimeKey = { surface: 'step', m: 'marketing', s: 'c2' };
let visible = 'visible';

function setup(key: () => TimeKey = () => STEP) {
  const sent: Body[] = [];
  const q = new EventQueue((b) => sent.push(b));
  q.enabled = true;
  const stop = startActivePulse(q, key);
  const secs = () => sent.flatMap((b) => b.time ?? []).reduce((n, t) => n + t.sec, 0);
  return { q, sent, stop, secs };
}
const input = () => window.dispatchEvent(new Event('pointerdown'));

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-07T16:42:00Z') });
  visible = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visible });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  pulseSurface.override = null;
});

describe('useActivePulse', () => {
  it('stops counting an idle open tab 90 seconds after the last input', () => {
    const { q, stop, secs } = setup();
    vi.advanceTimersByTime(5 * 60_000);
    q.flush();
    expect(secs()).toBe(IDLE_MS / 1000 - 1);
    stop();
  });

  it('counts nothing while the tab is hidden', () => {
    const { q, stop, secs } = setup();
    visible = 'hidden';
    vi.advanceTimersByTime(60_000);
    q.flush();
    expect(secs()).toBe(0);
    stop();
  });

  it('counts a playing video as active and watching, and stops 30 seconds after it stalls', () => {
    const { q, stop, sent } = setup();
    vi.advanceTimersByTime(IDLE_MS + 10_000);
    q.flush();
    sent.length = 0;
    const video = document.createElement('video');
    Object.defineProperty(video, 'paused', { configurable: true, get: () => false });
    document.body.append(video);
    for (let i = 0; i < 60; i++) {
      video.dispatchEvent(new Event('timeupdate'));
      vi.advanceTimersByTime(1_000);
    }
    vi.advanceTimersByTime(120_000);
    q.flush();
    const t = sent.flatMap((b) => b.time ?? []);
    const sec = t.reduce((n, x) => n + x.sec, 0);
    const w = t.reduce((n, x) => n + x.w, 0);
    expect(sec).toBeGreaterThanOrEqual(60 + 28);
    expect(sec).toBeLessThanOrEqual(60 + 30);
    expect(w).toBeGreaterThanOrEqual(60);
    expect(w).toBeLessThan(sec);
    video.remove();
    stop();
  });

  it('flushes on a page change after more than 10 seconds, time and events in one request', () => {
    let key = STEP;
    const { q, stop, sent } = setup(() => key);
    q.push({ name: 'tour_open' });
    vi.advanceTimersByTime(15_000);
    key = { surface: 'schedule' };
    vi.advanceTimersByTime(1_000);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.events).toEqual([{ name: 'tour_open' }]);
    // The page left, then the new page's first second, which rides along.
    expect(sent[0]!.time).toEqual([
      { surface: 'step', m: 'marketing', s: 'c2', sec: 15, w: 0 },
      { surface: 'schedule', sec: 1, w: 0 },
    ]);
    stop();
  });

  it('counts the replay drawer as Replay while it is open', () => {
    const { q, stop, sent } = setup();
    pulseSurface.override = 'replay';
    vi.advanceTimersByTime(5_000);
    q.flush();
    expect(sent[0]!.time).toEqual([{ surface: 'replay', sec: 5, w: 0 }]);
    stop();
  });

  it('forgets everything when stopped (the gate closed), and listens no more', () => {
    const { q, stop, sent } = setup();
    vi.advanceTimersByTime(20_000);
    stop();
    expect(q.collect).toBeNull();
    input();
    vi.advanceTimersByTime(20_000);
    q.flush();
    expect(sent).toEqual([]);
  });

  it('stays within § 10 over a simulated hour: at most one pulse a minute, however often the page changes', () => {
    let n = 0;
    const pages: TimeKey[] = [STEP, { surface: 'week', m: 'marketing' }, { surface: 'schedule' }, { surface: 'step', m: 'marketing', s: 'c3' }];
    const { q, stop, sent, secs } = setup(() => pages[Math.floor(n / 25) % pages.length]!);
    // A learner busy for an hour: input every 20 seconds and a new page every 25 seconds, with the shell's minute timer
    // (`useLearnerEvents`) asking too.
    const timer = window.setInterval(() => q.flushDue(), FLUSH_MS);
    for (n = 0; n < 3600; n++) {
      if (n % 20 === 0) input();
      vi.advanceTimersByTime(1_000);
    }
    window.clearInterval(timer);
    // Measured: 60 requests in the hour at most, each within the route's caps, and every active second sent.
    expect(sent.length).toBeLessThanOrEqual(60);
    for (const b of sent) expect((b.time ?? []).length).toBeLessThanOrEqual(8);
    q.flush();
    expect(secs()).toBe(3600);
    stop();
  });
});
