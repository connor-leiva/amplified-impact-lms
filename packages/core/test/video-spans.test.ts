import { describe, expect, it } from 'vitest';
import { MAX_SPANS, VIDEO_FINISHED, capSpans, spansSeconds, unionSpans, watchedPct } from '../src/video';

// D-279 (Learner Insights, spec § 5.4): watched spans kept across visits.

describe('unionSpans', () => {
  it('adds two visits up: 0 to 50 percent, then 50 to 100 percent, is the whole video', () => {
    const day1 = unionSpans([], [[0, 300]]);
    const day2 = unionSpans(day1, [[300, 600]]);
    expect(day2).toEqual([[0, 600]]);
    expect(watchedPct(day2, 600)).toBe(100);
  });

  it('joins spans within the one-second gap, keeps further ones apart, and sorts', () => {
    expect(unionSpans([[50, 60]], [[0, 10], [11, 20]])).toEqual([[0, 20], [50, 60]]);
    expect(unionSpans([[0, 10]], [[12, 20]])).toEqual([[0, 10], [12, 20]]);
  });

  it('is idempotent: the same spans posted twice change nothing, and a replay never inflates', () => {
    const once = unionSpans([], [[0, 100], [200, 250]]);
    expect(unionSpans(once, [[0, 100], [200, 250]])).toEqual(once);
    expect(spansSeconds(unionSpans(once, [[10, 90]]))).toBe(150);
  });

  it('drops pairs that are not finite, reversed, empty or negative', () => {
    expect(unionSpans([], [[5, 5], [9, 3], [Number.NaN, 4], [-3, 2], [1, Infinity]] as [number, number][])).toEqual([]);
  });
});

describe('capSpans', () => {
  it('keeps at most 120 intervals, joining the smallest gaps first and losing no watched second', () => {
    const many: [number, number][] = Array.from({ length: 130 }, (_, i) => [i * 10, i * 10 + 5]);
    many[3] = [30, 39]; // a one-second gap to the next span: the first to be joined
    const capped = capSpans(many);
    expect(capped).toHaveLength(MAX_SPANS);
    expect(capped.some(([a, b]) => a <= 30 && b >= 45)).toBe(true);
    expect(capped.every(([a, b], i) => b > a && (i === 0 || a > capped[i - 1]![1]))).toBe(true);
    expect(spansSeconds(capped)).toBeGreaterThanOrEqual(spansSeconds(many));
    expect(capSpans(many.slice(0, 5))).toEqual(many.slice(0, 5));
  });
});

describe('watchedPct', () => {
  it('reads 0 for a video with no duration and never over 100', () => {
    expect(watchedPct([[0, 10]], 0)).toBe(0);
    expect(watchedPct([[0, 900]], 600)).toBe(100);
    expect(watchedPct([[0, 540]], 600) / 100).toBeGreaterThanOrEqual(VIDEO_FINISHED);
  });
});
