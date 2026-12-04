import { describe, expect, it } from 'vitest';
import { BUCKET_MS, CLIENT_EVENT_NAMES, CLIENT_QUEUE_MAX, IDLE_MS, KEY_FLUSH_SEC, LEARNER_EVENT_NAMES, LEARNER_SURFACES, PULSE_LIMITS, SURFACE_LABEL, SURFACE_LABELS, TimeTally, VIDEO_FRESH_MS, WATCHING_FRESH_MS, isActive, timeBucketOf, isRouteTemplate, minuteAllowance, pageViewOf, validateEvent, validatePulse } from '../src/learner-events';
import type { ActivityState, TimeKey } from '../src/learner-events';

// D-279 (Learner Insights, spec §§ 6, 7, 9.1): what the server keeps of a browser's pulse.

const ctx = { knownModule: (m: string) => m.startsWith('accelerator-week-') };

describe('the closed lists', () => {
  it('lets browsers send only the client names, all of them known names', () => {
    expect(CLIENT_EVENT_NAMES.every((n) => (LEARNER_EVENT_NAMES as readonly string[]).includes(n))).toBe(true);
    for (const server of ['video_play', 'video_complete', 'download_vault', 'download_module_file', 'session_join', 'skill_open']) {
      expect((CLIENT_EVENT_NAMES as readonly string[]).includes(server)).toBe(false);
    }
  });
});

describe('timeBucketOf', () => {
  it('floors to five minutes', () => {
    const t = Date.parse('2026-12-08T15:07:42Z');
    expect(timeBucketOf(t)).toBe(Date.parse('2026-12-08T15:05:00Z'));
    expect(timeBucketOf(timeBucketOf(t))).toBe(timeBucketOf(t));
    expect(BUCKET_MS).toBe(300_000);
  });
});

describe('validatePulse', () => {
  it('keeps a valid pulse, clamping seconds to 120 and watching to the seconds', () => {
    const v = validatePulse(
      { time: [{ m: 'accelerator-week-1', s: 'c2', surface: 'step', sec: 500, w: 900 }], events: [{ name: 'transcript_open', m: 'accelerator-week-1', s: 'c2', target: 'v09', route: '/learn/week/:week/step/:step' }] },
      ctx,
    );
    expect(v.time).toEqual([{ moduleId: 'accelerator-week-1', stepId: 'c2', surface: 'step', sec: 120, watching: 120 }]);
    expect(v.events).toEqual([{ name: 'transcript_open', moduleId: 'accelerator-week-1', stepId: 'c2', target: 'v09', route: '/learn/week/:week/step/:step', data: null }]);
    expect(v.dropped).toBe(0);
  });

  it('drops unknown and server-only names, unknown surfaces and modules, raw URLs and zero seconds', () => {
    const v = validatePulse(
      {
        time: [
          { surface: 'nowhere', sec: 10, w: 0 },
          { m: 'not-a-week', surface: 'step', sec: 10, w: 0 },
          { surface: 'home', sec: 0, w: 0 },
          { surface: 'home', sec: 30, w: -5 },
        ],
        events: [
          { name: 'made_up' },
          { name: 'download_vault', target: 'r1' },
          { name: 'page_view', route: 'https://example.com/learn?x=1' },
          { name: 'page_view', route: '/learn/week/:week?tab=1' },
          { name: 'kit_action', target: 'x'.repeat(201) },
          { name: 'path_switch', data: { from: 'claude', to: 'chatgpt' } },
        ],
      },
      ctx,
    );
    expect(v.time).toEqual([{ moduleId: '', stepId: '', surface: 'home', sec: 30, watching: 0 }]);
    expect(v.events.map((e) => e.name)).toEqual(['path_switch']);
    expect(v.dropped).toBe(8);
  });

  it('keeps at most 8 time items and 20 events per request', () => {
    const v = validatePulse({ time: Array.from({ length: 10 }, () => ({ surface: 'home', sec: 5, w: 0 })), events: Array.from({ length: 25 }, () => ({ name: 'tour_open' })) }, ctx);
    expect(v.time).toHaveLength(PULSE_LIMITS.timeItems);
    expect(v.events).toHaveLength(PULSE_LIMITS.events);
    expect(v.dropped).toBe(7);
  });

  it('answers any input, never throws', () => {
    for (const b of [null, undefined, 'x', 7, [], { time: 'x', events: {} }, { time: [null], events: [7] }]) {
      expect(() => validatePulse(b, ctx)).not.toThrow();
    }
    expect(validatePulse({ events: [{ name: 'tour_open', data: { big: 'x'.repeat(2000) } }] }, ctx).events).toEqual([]);
  });
});

describe('validateEvent and the route rule', () => {
  it('checks server events by the full list', () => {
    expect(validateEvent({ name: 'download_vault', target: 'r1' })).toMatchObject({ name: 'download_vault', target: 'r1' });
    expect(validateEvent({ name: 'nope' as never })).toBeNull();
    expect(isRouteTemplate('/learn/week/:week')).toBe(true);
    expect(isRouteTemplate('//evil.example')).toBe(false);
  });
});

describe('minuteAllowance', () => {
  it('lets a learner add at most 150 seconds per rolling minute', () => {
    const now = 1_000_000;
    expect(minuteAllowance([], now)).toBe(150);
    expect(minuteAllowance([[now - 30_000, 120]], now)).toBe(30);
    expect(minuteAllowance([[now - 61_000, 120], [now - 1_000, 100]], now)).toBe(50);
  });
});

describe('pageViewOf (D-280)', () => {
  it('names each learner page by its route template, never the raw path', () => {
    expect(pageViewOf('/learn')).toEqual({ route: '/learn', surface: 'home', week: null, step: null });
    expect(pageViewOf('/learn/week/2/step/3')).toEqual({ route: '/learn/week/:week/step/:step', surface: 'step', week: 2, step: 3 });
    expect(pageViewOf('/learn/week/0')).toMatchObject({ route: '/learn/week/:week', surface: 'week', week: 0 });
    expect(pageViewOf('/learn/week/0/intake')).toMatchObject({ surface: 'intake', week: 0 });
    expect(pageViewOf('/learn/skills/listing-launch')).toMatchObject({ route: '/learn/skills/:slug', surface: 'skill' });
    expect(pageViewOf('/learn/employees/marketing')).toMatchObject({ route: '/learn/employees/:id', surface: 'hire' });
    expect(pageViewOf('/learn/somewhere/else')).toMatchObject({ route: '/learn/*', surface: 'other' });
    expect(pageViewOf('/admin')).toBeNull();
    for (const p of ['/learn', '/learn/week/1/step/2', '/learn/community/abc']) expect(isRouteTemplate(pageViewOf(p)!.route)).toBe(true);
  });
});

describe('the heartbeat (D-282, spec § 7)', () => {
  const T0 = 1_796_000_000_000;
  const on = (o: Partial<ActivityState> = {}): ActivityState => ({ visible: true, focused: true, lastInput: T0, lastVideo: 0, ...o });
  const KEY: TimeKey = { surface: 'step', m: 'marketing', s: 'c2' };
  /** Ticks once a second from `from` for `n` seconds, with the state `a(t)`. Returns how many ticks asked to flush. */
  const run = (t: TimeTally, from: number, n: number, a: (now: number) => ActivityState, key: TimeKey = KEY): number => {
    let flushes = 0;
    for (let i = 1; i <= n; i++) if (t.tick(from + i * 1000, a(from + i * 1000), key)) flushes++;
    return flushes;
  };

  it('stops counting 90 seconds after the last input, and does not back-fill when input comes back', () => {
    const t = new TimeTally();
    run(t, T0, 300, () => on());
    expect(t.seconds).toBe(IDLE_MS / 1000 - 1);
    run(t, T0 + 300_000, 10, () => on({ lastInput: T0 + 300_000 }));
    expect(t.seconds).toBe(IDLE_MS / 1000 - 1 + 10);
  });

  it('counts nothing in a hidden tab or one without focus', () => {
    const t = new TimeTally();
    run(t, T0, 30, () => on({ visible: false }));
    run(t, T0, 30, () => on({ focused: false }));
    expect(t.seconds).toBe(0);
    expect(t.take()).toEqual([]);
  });

  it('counts a playing video without input, as watching, and stops 30 seconds after it stalls', () => {
    const t = new TimeTally();
    // No input since long ago; the video moves every second for 60 seconds, then stalls.
    run(t, T0 + 200_000, 120, (now) => on({ lastVideo: Math.min(now, T0 + 260_000) }));
    const [item] = t.take();
    expect(item).toMatchObject({ surface: 'step', m: 'marketing', s: 'c2' });
    expect(item!.sec).toBe(60 + VIDEO_FRESH_MS / 1000 - 1);
    expect(item!.w).toBe(60 + WATCHING_FRESH_MS / 1000 - 1);
  });

  it('asks for a flush when the page changes after more than 10 seconds, and not after fewer', () => {
    const t = new TimeTally();
    expect(run(t, T0, KEY_FLUSH_SEC, () => on())).toBe(0);
    expect(t.tick(T0 + 20_000, on(), { surface: 'schedule' })).toBe(false);
    run(t, T0 + 20_000, 11, () => on(), { surface: 'schedule' });
    expect(t.tick(T0 + 40_000, on(), KEY)).toBe(true);
    expect(t.take().map((x) => [x.surface, x.sec])).toEqual([
      ['step', 10],
      ['schedule', 12],
      ['step', 1],
    ]);
  });

  it('hands over at most 8 items a flush, keeps the rest, holds at most 50 and no item over 120 seconds', () => {
    const t = new TimeTally();
    for (let i = 0; i < 60; i++) run(t, T0 + i * 10_000, 2, () => on({ lastInput: T0 + i * 10_000 }), { surface: 'step', m: 'marketing', s: `s${i}` });
    const first = t.take();
    expect(first).toHaveLength(PULSE_LIMITS.timeItems);
    expect(first[0]!.s).toBe('s10');
    let left = 0;
    for (let x = t.take(); x.length; x = t.take()) left += x.length;
    expect(PULSE_LIMITS.timeItems + left).toBe(CLIENT_QUEUE_MAX);
    run(t, T0, 89, (now) => on({ lastInput: now }));
    run(t, T0 + 89_000, 89, (now) => on({ lastInput: now }));
    expect(t.take().map((x) => x.sec)).toEqual([120, 58]);
  });

  it('forgets everything on reset (the gate closed)', () => {
    const t = new TimeTally();
    run(t, T0, 20, () => on());
    t.reset();
    expect(t.take()).toEqual([]);
  });

  it('is active only when visible and focused, with input in 90 seconds or a video in 30', () => {
    expect(isActive(on(), T0 + IDLE_MS - 1)).toBe(true);
    expect(isActive(on(), T0 + IDLE_MS)).toBe(false);
    expect(isActive(on({ lastVideo: T0 + IDLE_MS }), T0 + IDLE_MS + VIDEO_FRESH_MS - 1)).toBe(true);
    expect(isActive(on({ visible: false }), T0)).toBe(false);
  });

  it('puts every stored surface in one of the mockup’s By Surface rows', () => {
    for (const s of LEARNER_SURFACES) expect(SURFACE_LABELS).toContain(SURFACE_LABEL[s]);
    expect(SURFACE_LABEL.step).toBe('Step');
    expect(SURFACE_LABEL.week).toBe('Week Page');
  });
});
