import { describe, expect, it } from 'vitest';
import { BUCKET_MS, CLIENT_EVENT_NAMES, LEARNER_EVENT_NAMES, PULSE_LIMITS, timeBucketOf, isRouteTemplate, minuteAllowance, pageViewOf, validateEvent, validatePulse } from '../src/learner-events';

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
