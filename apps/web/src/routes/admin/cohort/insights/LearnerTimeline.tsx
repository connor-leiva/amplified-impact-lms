import clsx from 'clsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { STEP_STATE_LABEL, learnerFacts, minutesLabel, stampOr, stepLabel } from '@ai/core/cohort-insights';
import type { InsLearner, InsightsModel } from '@ai/core/cohort-insights';
import { TIMELINE_CHIPS, timelineRows, timelineVM } from '@ai/core/cohort-insights-timeline';
import type { InsightsTimeline, TimelineChip, TimelineRow } from '@ai/core/cohort-insights-timeline';
import { Button } from '../../../../components/r2/Button';
import { ErrorState, Sel, Skel, Stamp, Timeline, k } from '../../../../components/r2/kit';
import { useDb } from '../../../../data/hooks';
import { errorCopy } from '../../../console/console.vm';
import p from '../../people/People.module.css';
import { LinkFacts } from '../parts';
import { INS_COPY as C, STATE_CLASS, fixtureTimeline, whenOr } from './insights.vm';
import { HGlyph, InsEmpty } from './parts';
import s from './Insights.module.css';

// D-283 (Learner Insights, PR 6; spec § 12.7): one learner's timeline (the mockup's `InsLearner`). One component, two
// homes: the Insights drawer and the person page's Learning Activity tab. Reads
// `GET /api/console/insights/user/:userId/timeline` a hundred at a time (Load Older asks for the next hundred); the fixture
// build makes its rows from the fixture's own. Nothing here writes.

const FIXTURE = import.meta.env.VITE_DATA_SOURCE === 'fixture';

async function readTimeline(userId: string, before: number | null): Promise<InsightsTimeline> {
  const q = before === null ? '' : `?before=${before}`;
  const res = await fetch(`/api/console/insights/user/${encodeURIComponent(userId)}/timeline${q}`, { credentials: 'include', headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as InsightsTimeline;
}

type Load = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; rows: TimelineRow[]; next: number | null; more: boolean };

export function LearnerTimeline({ m, l, at, chips0 }: { m: InsightsModel; l: InsLearner; at?: string; chips0?: readonly TimelineChip[] }) {
  const db = useDb();
  const [chips, setChips] = useState<readonly TimelineChip[]>(chips0 ?? []);
  const [week, setWeek] = useState<number | null>(null);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [tries, setTries] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);

  const page = (before: number | null): Promise<InsightsTimeline> =>
    FIXTURE ? Promise.resolve(timelineRows(l.id, fixtureTimeline(db, m.cohortId, m.now, l.id), before ?? Number.POSITIVE_INFINITY)) : readTimeline(l.id, before);

  useEffect(() => {
    let alive = true;
    setLoad({ kind: 'loading' });
    page(null).then(
      (t) => alive && setLoad({ kind: 'ready', rows: t.rows, next: t.next, more: false }),
      () => alive && setLoad({ kind: 'failed' }),
    );
    return () => {
      alive = false;
    };
    // One learner's read, once per learner (and per Retry).
  }, [l.id, tries]);

  const older = () => {
    if (load.kind !== 'ready' || load.next === null || load.more) return;
    setLoad({ ...load, more: true });
    page(load.next).then(
      (t) => setLoad({ kind: 'ready', rows: [...load.rows, ...t.rows], next: t.next, more: false }),
      () => setLoad({ ...load, more: false }),
    );
  };

  const rows = load.kind === 'ready' ? load.rows : [];
  const vm = useMemo(() => timelineVM(db, m, rows, { chips, week }, at ?? null), [db, m, rows, chips, week, at]);

  // Opened at a step: its first item, in view (once).
  useEffect(() => {
    if (scrolled.current || !at || load.kind !== 'ready' || !body.current) return;
    const el = body.current;
    // After the drawer's first layout, so the scroll lands.
    const id = requestAnimationFrame(() => {
      scrolled.current = true;
      el.querySelector(`[data-step="${CSS.escape(at)}"]`)?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(id);
  }, [at, load.kind]);

  const f = learnerFacts(m, l);
  const empty = load.kind === 'ready' && vm.total === 0;
  const step = at ? (m.weeks.flatMap((w) => w.steps).find((x) => x.key === at) ?? null) : null;
  const state = step ? m.state(l.id, step.key) : null;
  const weeks = m.weeks.filter((w) => w.open);
  const toggle = (c: TimelineChip) => setChips(chips.includes(c) ? chips.filter((x) => x !== c) : [...chips, c]);
  const joined = db.users.find((u) => u.id === l.id)?.joined ?? null;
  const predates = !empty && load.kind === 'ready' && (m.trackingStartedAt === null || (joined !== null && joined < m.trackingStartedAt));

  return (
    <div className={k.col} ref={body} data-timeline="">
      <span className={k.me}>
        {C.drawer.lastActive} {empty ? 'Never' : <Stamp v={stampOr(l.lastActive)} />}
        {l.test ? ` · ${C.drawer.testNote}` : ''}
      </span>
      <LinkFacts
        items={[
          { label: 'Time In Range', value: minutesLabel(empty ? 0 : m.seconds(l.id, true) / 60), onClick: () => setChips(['Time']) },
          { label: 'Videos Finished', value: `${empty ? 0 : f.videosFinished} of ${f.videosTotal}`, onClick: () => setChips(['Watching']) },
          { label: 'Steps Done', value: `${empty ? 0 : f.stepsDone} of ${f.stepsTotal}`, onClick: () => setChips(['Steps']) },
        ]}
      />
      {step && state ? (
        <div className={clsx(k.note, s.note)}>
          <span className={clsx(s.hc, s[STATE_CLASS[state]])} aria-hidden="true">
            <HGlyph st={state} />
          </span>
          <span>
            <b>
              {stepLabel(step)}: {STEP_STATE_LABEL[state]}.
            </b>{' '}
            {vm.atHasItems ? C.timeline.marked : C.timeline.nothingAt}
          </span>
        </div>
      ) : null}
      <div className={k.row}>
        <div className={p.chs} role="group" aria-label={C.timeline.kind}>
          {TIMELINE_CHIPS.map(([c]) => {
            const on = chips.includes(c);
            return (
              <button key={c} type="button" className={clsx(p.ch, on && p.on)} aria-pressed={on} onClick={() => toggle(c)}>
                {c}
              </button>
            );
          })}
        </div>
        <Sel aria-label="Week" value={week ?? ''} onChange={(e) => setWeek(e.target.value === '' ? null : Number(e.target.value))}>
          <option value="">{C.videos.allWeeks}</option>
          {weeks.map((w) => (
            <option key={w.n} value={w.n}>
              Week {w.n}
            </option>
          ))}
        </Sel>
      </div>
      {load.kind === 'failed' ? (
        <section className={k.cd}>
          <ErrorState copy={errorCopy('failed')} onRetry={() => setTries((n) => n + 1)} />
        </section>
      ) : load.kind === 'loading' ? (
        <Skel lines={6} />
      ) : empty ? (
        <InsEmpty icon="r2Audit" title={C.timeline.empty} />
      ) : !vm.shown ? (
        <InsEmpty
          icon="r2Search"
          title={C.noMatch}
          clear={() => {
            setChips([]);
            setWeek(null);
          }}
        />
      ) : (
        <div className={s.tlDays}>
          {vm.days.map((g) => (
            <div key={g.day} className={s.tld}>
              <span className={s.tlh}>{g.label}</span>
              <div>
                <Timeline items={g.items.map((x) => ({ key: x.key, text: x.text, extra: x.extra, when: x.when, step: x.stepKey, hit: !!at && x.stepKey === at }))} />
              </div>
            </div>
          ))}
        </div>
      )}
      {load.kind === 'ready' && load.next !== null ? (
        <Button className={s.older} onClick={older} disabled={load.more}>
          {C.timeline.older}
        </Button>
      ) : null}
      {predates ? (
        <p className={k.me}>
          {C.timeline.predates(whenOr(m.trackingStartedAt))}
        </p>
      ) : null}
    </div>
  );
}
