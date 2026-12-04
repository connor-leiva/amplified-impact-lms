import { useEffect, useMemo } from 'react';
import { useLocation } from 'react-router';
import { CLIENT_QUEUE_MAX, FLUSH_MS, PAGE_VIEW_DEDUPE_MS, PULSE_LIMITS, pageViewOf } from '@ai/core';
import { weekModuleId } from '@ai/core/cohort-learner';
import type { ClientEventName, Db, TimeItem, TimeKey } from '@ai/core';
import { isFixture } from '../../data/boot';
import { useMasquerade } from '../../data/masquerade';
import type { Viewer } from '../../data/repository';
import { writesThrough } from './useLearnerPrefs';
import { useActivePulse } from './useActivePulse';

// D-280 (Learner Insights, PR 3; spec §§ 6, 7, 8): what the learner's browser records, and the one gate on it.
//
// `track(name, fields)` queues one event; the queue goes to `POST /api/learn/pulse` every minute, when the tab is hidden
// and when it is closed. Nothing is ever shown or waited on: a failed send is dropped, and no learner sees a change.
//
// THE GATE (spec § 8). Nothing is queued unless the shell's `useLearnerEvents` has opened it, which it does only for
// a learner, in http mode, in a tab that is not a staff preview, with no masquerade: `useLearnerPrefs`' own predicate
// (`writesThrough`), plus the learner and fixture checks. A step page a staff member previews (`local`) or one whose
// Mark is disabled never tracks either, because a staff viewer never opens the gate. In fixture mode, demo controls and
// `?as=` included, it is never opened.
//
// SENDING. `fetch` with `keepalive`, same origin, JSON: the pulse route's guard asks for `content-type:
// application/json` and this origin, which a keepalive fetch sends on a hidden tab and a closing page alike. Not
// `sendBeacon`: a Blob typed `application/json` is not a CORS-safelisted type, and some browsers refuse to send one.

/** One event as the browser queues it (`PulseBody.events`). */
export interface QueuedEvent {
  name: ClientEventName;
  m?: string;
  s?: string;
  target?: string;
  route?: string;
  data?: Record<string, unknown>;
}

/** One request's body: the queued events and, since D-282, the heartbeat's time items. Either may be absent. */
export type PulseSender = (body: { events?: QueuedEvent[]; time?: TimeItem[] }) => void;

/**
 * The queue, apart from React and the network so its rules are testable: at most 50 items, the oldest dropped first;
 * the same page within 30 seconds is one `page_view`; a flush sends at most 20 (the route's cap) and keeps the rest.
 */
export class EventQueue {
  private items: QueuedEvent[] = [];
  private views = new Map<string, number>();
  /** The page the learner is on, from the last `page_view`: an action without its own module, step or route takes these. */
  private page: Pick<QueuedEvent, 'm' | 's' | 'route'> = {};
  private lastSent = Number.NEGATIVE_INFINITY;
  enabled = false;
  /** D-282: the heartbeat's time items, taken at each flush so one request carries both (spec § 7). */
  collect: (() => TimeItem[]) | null = null;

  constructor(
    private readonly send: PulseSender,
    private readonly now: () => number = () => Date.now(),
  ) {}

  get size(): number {
    return this.items.length;
  }

  push(e: QueuedEvent): boolean {
    if (!this.enabled) return false;
    if (e.name === 'page_view') {
      this.page = { ...(e.m ? { m: e.m } : {}), ...(e.s ? { s: e.s } : {}), ...(e.route ? { route: e.route } : {}) };
      const key = `${e.route ?? ''}|${e.m ?? ''}|${e.s ?? ''}`;
      const at = this.now();
      const last = this.views.get(key);
      if (last !== undefined && at - last < PAGE_VIEW_DEDUPE_MS) return false;
      this.views.set(key, at);
      if (this.views.size > 200) this.views.clear();
    } else if (e.m === undefined && e.route === undefined) {
      e = { ...this.page, ...e };
    }
    this.items.push(e);
    if (this.items.length > CLIENT_QUEUE_MAX) this.items.splice(0, this.items.length - CLIENT_QUEUE_MAX);
    return true;
  }

  /** Sends what is queued now: the tab is being hidden or closed. */
  flush(): void {
    const time = this.collect?.() ?? [];
    if (!this.items.length && !time.length) return;
    const events = this.items.splice(0, PULSE_LIMITS.events);
    this.lastSent = this.now();
    try {
      this.send({ ...(events.length ? { events } : {}), ...(time.length ? { time } : {}) });
    } catch {
      // Analytics never breaks the page (spec § 10).
    }
  }

  /**
   * D-282: sends unless something went in the last minute, so an open tab sends at most one pulse a minute (spec § 10)
   * besides the one when it is hidden or closed. The minute's timer and a page change after 10 seconds both ask this.
   */
  flushDue(): void {
    if (this.now() - this.lastSent >= FLUSH_MS - 1_000) this.flush();
  }

  /** Closing the gate drops what is queued: nothing recorded before a masquerade starts is sent during it. */
  close(): void {
    this.enabled = false;
    this.items = [];
    this.views.clear();
    this.page = {};
  }
}

const sendPulse: PulseSender = (body) => {
  void fetch('/api/learn/pulse', {
    method: 'POST',
    credentials: 'same-origin',
    keepalive: true,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => undefined);
};

/** The tab's one queue. */
export const learnerEvents = new EventQueue(sendPulse);

/** Whether this tab records anything now (the shell's gate). D-281: the watch sync asks the same. */
export const trackingOn = (): boolean => learnerEvents.enabled;

/**
 * Records one learner action (spec § 6). A one-line call at the control; a no-op unless the shell opened the gate, so it
 * is safe anywhere, the fixture build and staff views included.
 */
export function track(name: Exclude<ClientEventName, 'page_view'>, fields: Omit<QueuedEvent, 'name'> = {}): void {
  learnerEvents.push({ name, ...fields });
}

/** Whether this tab records anything: a learner, http mode, not a preview, no masquerade (spec § 8). */
export function tracksThrough(viewer: Viewer, source: 'fixture' | 'http', mq: Parameters<typeof writesThrough>[2]): boolean {
  return viewer.actor.kind === 'learner' && source === 'http' && writesThrough(viewer, source, mq);
}

/** The page's module and step ids, from its week and step numbers and the learner's cohort (spec § 6: columns). */
export function pageIdsOf(db: Db, cohortId: string | null | undefined, week: number | null, step: number | null): { m?: string; s?: string } {
  if (week === null) return {};
  const cohort = db.cohorts.find((c) => c.id === cohortId) ?? null;
  const m = weekModuleId(cohort, week);
  if (!m) return {};
  const s = step === null ? undefined : db.modules.find((x) => x.id === m)?.checklist[step - 1]?.id;
  return s ? { m, s } : { m };
}

/**
 * Mounted once, in the learner shell: opens or closes the gate, records `page_view` on each page, flushes every minute
 * and when the tab is hidden or closed.
 */
export function useLearnerEvents(viewer: Viewer, db: Db, cohortId: string | null | undefined): void {
  const mq = useMasquerade();
  const on = tracksThrough(viewer, isFixture ? 'fixture' : 'http', mq);
  const { pathname } = useLocation();

  useEffect(() => {
    if (!on) {
      learnerEvents.close();
      return;
    }
    learnerEvents.enabled = true;
    const flush = () => learnerEvents.flush();
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    const timer = window.setInterval(() => learnerEvents.flushDue(), FLUSH_MS);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [on]);

  const page = useMemo(() => pageViewOf(pathname), [pathname]);
  const ids = useMemo(() => (page ? pageIdsOf(db, cohortId, page.week, page.step) : {}), [db, cohortId, page]);
  // D-282: the heartbeat counts active seconds against this page (spec § 7). After the effect above, so its cleanup's
  // flush still takes the time counted.
  const key = useMemo((): TimeKey => ({ surface: page?.surface ?? 'other', ...ids }), [page, ids]);
  useActivePulse(on, key);
  useEffect(() => {
    if (!on || !page) return;
    learnerEvents.push({ name: 'page_view', route: page.route, ...ids });
    // `ids` follows `page` and the snapshot; a new snapshot for the same page is not a new view (the dedupe holds it).
  }, [on, page, ids]);
}
