// D-280 (spec §§ 6, 8): the learner's event queue and its one gate.
import { describe, expect, it, vi } from 'vitest';
import type { Actor } from '@ai/core';
import { CLIENT_QUEUE_MAX, PAGE_VIEW_DEDUPE_MS, PULSE_LIMITS } from '@ai/core';
import type { MasqueradeState } from '../../data/masquerade';
import type { Viewer } from '../../data/repository';
import { EventQueue, tracksThrough } from './useLearnerEvents';
import type { QueuedEvent } from './useLearnerEvents';

const learner: Viewer = { actor: { kind: 'learner', userId: 'u_acctest' } as Actor, role: 'learner' };
const none = { status: 'none' } as MasqueradeState;

function queue() {
  let now = 1_000_000;
  const sent: QueuedEvent[][] = [];
  const q = new EventQueue((b) => sent.push(b.events ?? []), () => now);
  q.enabled = true;
  return { q, sent, tick: (ms: number) => (now += ms) };
}

describe('the queue', () => {
  it('records nothing until the gate opens, and drops what it holds when it closes', () => {
    const sent: QueuedEvent[][] = [];
    const q = new EventQueue((b) => sent.push(b.events ?? []));
    expect(q.push({ name: 'tour_open' })).toBe(false);
    q.enabled = true;
    q.push({ name: 'tour_open' });
    q.close();
    expect(q.push({ name: 'tour_open' })).toBe(false);
    q.flush();
    expect(sent).toEqual([]);
  });

  it('records the same page once within 30 seconds, and again after', () => {
    const { q, tick } = queue();
    const view = { name: 'page_view' as const, route: '/learn/week/:week/step/:step', m: 'm1', s: 's1' };
    expect(q.push(view)).toBe(true);
    tick(PAGE_VIEW_DEDUPE_MS - 1);
    expect(q.push(view)).toBe(false);
    expect(q.push({ ...view, s: 's2' })).toBe(true);
    tick(1);
    expect(q.push(view)).toBe(true);
    expect(q.size).toBe(3);
  });

  it('keeps the newest 50, dropping the oldest', () => {
    const { q, sent } = queue();
    for (let i = 0; i < CLIENT_QUEUE_MAX + 5; i++) q.push({ name: 'kit_action', target: `k${i}` });
    expect(q.size).toBe(CLIENT_QUEUE_MAX);
    q.flush();
    expect(sent[0]![0]!.target).toBe('k5');
  });

  it('sends at most 20 a request and keeps the rest for the next flush', () => {
    const { q, sent } = queue();
    for (let i = 0; i < 25; i++) q.push({ name: 'tour_open' });
    q.flush();
    expect(sent.map((b) => b.length)).toEqual([PULSE_LIMITS.events]);
    q.flush();
    expect(sent.map((b) => b.length)).toEqual([20, 5]);
    q.flush();
    expect(sent.length).toBe(2);
  });

  it('gives an action the page it happened on, unless it names its own', () => {
    const { q, sent } = queue();
    q.push({ name: 'page_view', route: '/learn/week/:week/step/:step', m: 'm1', s: 's2' });
    q.push({ name: 'transcript_open', target: 'v1' });
    q.push({ name: 'calendar_add', route: '/learn/schedule', target: 'sess1' });
    q.flush();
    expect(sent[0]).toEqual([
      { name: 'page_view', route: '/learn/week/:week/step/:step', m: 'm1', s: 's2' },
      { name: 'transcript_open', route: '/learn/week/:week/step/:step', m: 'm1', s: 's2', target: 'v1' },
      { name: 'calendar_add', route: '/learn/schedule', target: 'sess1' },
    ]);
  });

  it('never throws when sending fails', () => {
    const q = new EventQueue(() => {
      throw new Error('offline');
    });
    q.enabled = true;
    q.push({ name: 'tour_open' });
    expect(() => q.flush()).not.toThrow();
  });
});

describe('the gate (spec § 8)', () => {
  it('opens for a learner in http mode, no preview, no masquerade', () => {
    expect(tracksThrough(learner, 'http', none)).toBe(true);
  });
  it('stays shut in fixture mode, a staff preview, a masquerade (or one not yet known) and for staff', () => {
    expect(tracksThrough(learner, 'fixture', none)).toBe(false);
    expect(tracksThrough({ ...learner, preview: 'agent' }, 'http', none)).toBe(false);
    expect(tracksThrough(learner, 'http', { status: 'active' } as MasqueradeState)).toBe(false);
    expect(tracksThrough(learner, 'http', { status: 'unknown' } as MasqueradeState)).toBe(false);
    // Staff: a step page's `local` mode and a disabled Mark are staff views, so this covers both.
    expect(tracksThrough({ actor: { kind: 'staff', staffId: 'st1' } as Actor, role: 'admin' }, 'http', none)).toBe(false);
  });
});

describe('track', () => {
  it('is a no-op until the shell opens the gate', async () => {
    vi.resetModules();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    const mod = await import('./useLearnerEvents');
    mod.track('tour_open');
    mod.learnerEvents.flush();
    expect(fetchSpy).not.toHaveBeenCalled();
    mod.learnerEvents.enabled = true;
    mod.track('tour_open');
    mod.learnerEvents.flush();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe('/api/learn/pulse');
    expect(init).toMatchObject({ method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'application/json' } });
    expect(JSON.parse(String(init!.body))).toEqual({ events: [{ name: 'tour_open' }] });
    mod.learnerEvents.close();
    fetchSpy.mockRestore();
  });
});
