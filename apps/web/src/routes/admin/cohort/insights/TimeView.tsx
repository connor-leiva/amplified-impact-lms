import { useState } from 'react';
import { SURFACE_LABELS } from '@ai/core';
import { minutesLabel, stepLabel } from '@ai/core/cohort-insights';
import type { SurfaceLabel } from '@ai/core';
import { NO_TIME_FILTERS, timeVM } from '@ai/core/cohort-insights-time';
import type { TimeFilters, TimeStepRowVM, TimeSurfaceRowVM } from '@ai/core/cohort-insights-time';
import { Card } from '../../../../components/r2/Card';
import { Table } from '../../../../components/r2/Table';
import type { Column } from '../../../../components/r2/Table';
import { ErrorState, Sel, Skel, Two, k } from '../../../../components/r2/kit';
import { errorCopy } from '../../../console/console.vm';
import type { InsApi } from './api';
import { INS_COPY as C, whenOr } from './insights.vm';
import { DayBars, Footnote, InsEmpty, NoMatch, NumLk } from './parts';
import s from './Insights.module.css';

// D-282, spec § 12.4: Time. Where does time go? Active minutes by program day, then Time Per Step and By Surface (the
// mockup's `InsTime`). Every figure opens the learners behind it; Learners and Never Opened open People, filtered.

export function TimeView({ api }: { api: InsApi }) {
  const { m, open, toPeople, load, err, retry, phone } = api;
  const [f, setF] = useState<TimeFilters>(NO_TIME_FILTERS);
  const set = (p: Partial<TimeFilters>) => setF((x) => ({ ...x, ...p }));
  const clear = () => setF(NO_TIME_FILTERS);
  const vm = timeVM(m, f);
  const filtered = f.week !== null || f.surface !== null;
  const weeks = m.weeks.filter((w) => w.open);
  const stepD = (r: TimeStepRowVM) => () => open({ k: 'time', of: { what: 'step', step: r.step.key, week: f.week } });
  const surfD = (r: TimeSurfaceRowVM) => () => open({ k: 'time', of: { what: 'surface', surface: r.surface, week: f.week } });

  const stepCols: Column<TimeStepRowVM>[] = [
    { key: 's', label: 'Step', width: 'minmax(220px,2fr)', value: (r) => r.step.w * 100 + r.step.s, cell: (r) => <Two a={r.step.title} b={stepLabel(r.step)} /> },
    { key: 'n', label: 'Learners', width: '84px', value: (r) => r.n, cell: (r) => <NumLk v={r.n} title="Opens People: who spent time on it" on={() => toPeople({ k: 'timeon', step: r.step.key })} /> },
    { key: 'med', label: 'Median Time', width: '104px', value: (r) => r.med, cell: (r) => <NumLk v={minutesLabel(r.med)} on={stepD(r)} /> },
    { key: 'tot', label: 'Total Time', width: '104px', value: (r) => r.tot, cell: (r) => <NumLk v={minutesLabel(r.tot)} on={stepD(r)} /> },
    { key: 'max', label: 'Longest', width: '92px', hideLap: true, hidePhone: true, value: (r) => r.max, cell: (r) => <NumLk v={minutesLabel(r.max)} on={stepD(r)} /> },
    { key: 'never', label: 'Never Opened', width: '112px', value: (r) => r.never, cell: (r) => <NumLk v={r.never} title="Opens People: who never opened it" on={() => toPeople({ k: 'never', step: r.step.key })} /> },
  ];
  const surfCols: Column<TimeSurfaceRowVM>[] = [
    { key: 'x', label: 'Surface', width: 'minmax(160px,1.6fr)', value: (r) => r.surface, cell: (r) => <span className={k.w5}>{r.surface}</span> },
    { key: 'n', label: 'Learners', width: '84px', value: (r) => r.n, cell: (r) => <NumLk v={r.n} title="Opens People: who spent time here" on={() => toPeople({ k: 'surface', surface: r.surface })} /> },
    { key: 'med', label: 'Median Time', width: '104px', value: (r) => r.med, cell: (r) => <NumLk v={minutesLabel(r.med)} on={surfD(r)} /> },
    {
      key: 'tot',
      label: 'Total Time',
      width: '190px',
      value: (r) => r.tot,
      cell: (r) => (
        <span className={`${k.col} ${k.col0}`}>
          <NumLk v={minutesLabel(r.tot)} on={surfD(r)} />
          {r.watch > 0 ? (
            <span className={k.me}>
              {C.time.watching} <NumLk v={minutesLabel(r.watch)} on={surfD(r)} />
            </span>
          ) : null}
        </span>
      ),
    },
  ];

  let body;
  if (err) body = <section className={k.cd}><ErrorState copy={errorCopy('failed')} onRetry={retry} /></section>;
  else if (load) body = <Skel lines={6} />;
  else if (vm.none) body = <InsEmpty icon="r2Usage" title={C.time.empty(whenOr(m.trackingStartedAt))} />;
  else if (vm.empty) body = filtered ? <NoMatch clear={clear} /> : <InsEmpty icon="r2Usage" title={C.time.noneInRange} />;
  else
    body = (
      <>
        <Card title={C.time.chart} sub={C.time.chartSub(vm.untrackedBefore)}>
          <DayBars
            days={vm.days.map((d) => d.day)}
            label="Active minutes by day"
            phone={phone}
            series={[{ label: C.time.activeMinutes, tone: 'for', unit: 'min', v: (d) => Math.round(vm.days.find((x) => x.day === d)?.min ?? 0) }]}
            onDay={(day) => open({ k: 'time', of: { what: 'day', day, week: f.week, surface: f.surface } })}
          />
        </Card>
        {vm.steps.length ? (
          <Table title={C.time.perStep} label={C.time.perStep} cols={stepCols} rows={vm.steps} rowKey={(r) => r.step.key} onRow={(r) => stepD(r)()} defaultSort={{ key: 'tot', dir: 'desc' }} empty={{ icon: 'r2Usage', title: C.time.noneInRange }} />
        ) : (
          <NoMatch clear={clear} />
        )}
        <Table title={C.time.bySurface} label={C.time.bySurface} cols={surfCols} rows={vm.surfaces} rowKey={(r) => r.surface} onRow={(r) => surfD(r)()} defaultSort={{ key: 'tot', dir: 'desc' }} empty={{ icon: 'r2Usage', title: C.time.noneInRange }} />
      </>
    );

  return (
    <div className={k.col}>
      <div className={`${s.filters} ${s.selects}`}>
        <Sel aria-label="Week" value={f.week ?? ''} onChange={(e) => set({ week: e.target.value === '' ? null : Number(e.target.value) })}>
          <option value="">{C.videos.allWeeks}</option>
          {weeks.map((w) => (
            <option key={w.n} value={w.n}>
              Week {w.n}
            </option>
          ))}
        </Sel>
        <Sel aria-label="Surface" value={f.surface ?? ''} onChange={(e) => set({ surface: (e.target.value || null) as SurfaceLabel | null })}>
          <option value="">{C.time.allSurfaces}</option>
          {SURFACE_LABELS.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </Sel>
      </div>
      {body}
      <Footnote>{C.time.note}</Footnote>
    </div>
  );
}
