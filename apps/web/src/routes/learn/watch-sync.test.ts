import { afterEach, describe, expect, it, vi } from 'vitest';
import { VIDEO_FINISHED } from '@ai/core';
import { resetWatchSync, saveWatched, serverFraction } from './watch-sync';
import type { WatchPost, WatchProgress } from './watch-sync';

// D-281 (spec § 5.4): the player's save, added up across visits through `/api/learn/watch`.

const p = (o: Partial<WatchProgress> = {}): WatchProgress => ({
  videoId: 'v1',
  maxPct: 0.4,
  lastPositionS: 240,
  spans: [{ start: 0, end: 240 }],
  durationS: 600,
  visit: 'visit-a',
  ...o,
});
const answer = (pct: number, completed = false): WatchPost => vi.fn(async () => ({ pct, completed }));
const failing: WatchPost = vi.fn(async () => {
  throw new Error('500');
});
const settle = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => resetWatchSync());

describe('saveWatched', () => {
  it('saves this visit as before, and posts nothing, when the tab does not record', async () => {
    const save = vi.fn();
    const post = answer(95, true);
    saveWatched('m1', p(), save, post, () => false);
    await settle();
    expect(post).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledExactlyOnceWith(0.4, 240);
  });

  it('saves as before when a player sends no spans (an older caller)', async () => {
    const save = vi.fn();
    const post = answer(95, true);
    saveWatched('m1', p({ spans: undefined }), save, post, () => true);
    await settle();
    expect(post).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledExactlyOnceWith(0.4, 240);
  });

  it('posts the spans and saves the larger of this visit and every visit added up', async () => {
    const save = vi.fn();
    const post = answer(95, true);
    saveWatched('m1', p(), save, post, () => true);
    await settle();
    expect(post).toHaveBeenCalledWith({ moduleId: 'm1', videoId: 'v1', durationS: 600, spans: [[0, 240]], visit: 'visit-a' });
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0]![0]).toBeGreaterThanOrEqual(VIDEO_FINISHED);
  });

  it('saves again only when the share rose by a point or more', async () => {
    const save = vi.fn();
    saveWatched('m1', p({ maxPct: 0.4 }), save, answer(40), () => true);
    await settle();
    saveWatched('m1', p({ maxPct: 0.405 }), save, answer(40), () => true);
    await settle();
    expect(save).toHaveBeenCalledOnce();
    saveWatched('m1', p({ maxPct: 0.42 }), save, answer(42), () => true);
    await settle();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('saves a forced save at once, before the answer comes', () => {
    const save = vi.fn();
    saveWatched('m1', p({ force: true }), save, () => new Promise(() => undefined), () => true);
    expect(save).toHaveBeenCalledExactlyOnceWith(0.4, 240);
  });

  it('falls back to this visit alone when the request fails', async () => {
    const save = vi.fn();
    saveWatched('m1', p(), save, failing, () => true);
    await settle();
    expect(save).toHaveBeenCalledExactlyOnceWith(0.4, 240);
  });
});

describe('serverFraction', () => {
  it('never reads a rounded 90 as finished unless the server said so', () => {
    expect(serverFraction({ pct: 90, completed: false })).toBeLessThan(VIDEO_FINISHED);
    expect(serverFraction({ pct: 90, completed: true })).toBeGreaterThanOrEqual(VIDEO_FINISHED);
    expect(serverFraction({ pct: 50, completed: false })).toBeCloseTo(0.495);
    expect(serverFraction({ pct: 0, completed: false })).toBe(0);
  });
});
