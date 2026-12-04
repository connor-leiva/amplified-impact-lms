import { useState } from 'react';
import { INSIGHT_KINDS } from '@ai/core';
import { NO_CLICKS_FILTERS, clicksVM, stampOr } from '@ai/core/cohort-insights';
import type { InsightKind } from '@ai/core';
import type { ClickRowVM, ClicksFilters } from '@ai/core/cohort-insights';
import { ErrorState, Sel, Skel, Stamp, Two, k } from '../../../../components/r2/kit';
import { Table } from '../../../../components/r2/Table';
import type { Column } from '../../../../components/r2/Table';
import { errorCopy } from '../../../console/console.vm';
import type { InsApi } from './api';
import { INS_COPY as C, whenOr } from './insights.vm';
import { Footnote, InsEmpty, LastStamp, NoMatch, NumLk } from './parts';
import s from './Insights.module.css';

// D-280, spec § 12.6: Never Clicked. What does nobody use? One row per thing worth clicking in the open weeks (core's
// `INSIGHT_TARGETS`), least used first. Clicked By and Never Clicked open who did and who never did.

export function ClicksView({ api }: { api: InsApi }) {
  const { m, open, load, err, retry } = api;
  const [f, setF] = useState<ClicksFilters>(NO_CLICKS_FILTERS);
  const set = (p: Partial<ClicksFilters>) => setF((x) => ({ ...x, ...p }));
  const clear = () => setF(NO_CLICKS_FILTERS);
  const vm = clicksVM(m, f);
  const when = whenOr(m.trackingStartedAt);
  const D = (r: ClickRowVM, st: 'All' | 'Clicked' | 'Never') => () => open({ k: 'thing', id: r.thing.id, st });

  const cols: Column<ClickRowVM>[] = [
    { key: 'g', label: 'Thing', width: 'minmax(220px,2fr)', value: (r) => r.thing.label, cell: (r) => <Two a={r.thing.label} b={r.thing.where} /> },
    { key: 'kind', label: 'Kind', width: '104px', value: (r) => r.thing.kind, cell: (r) => <span className={k.s2}>{r.thing.kind}</span> },
    { key: 'by', label: 'Clicked By', width: '100px', value: (r) => r.clickedBy.length, cell: (r) => <NumLk v={`${r.clickedBy.length} of ${r.n}`} title="Opens who clicked it" on={D(r, 'Clicked')} /> },
    { key: 'never', label: 'Never Clicked', width: '112px', value: (r) => r.never.length, cell: (r) => <NumLk v={r.never.length} title="Opens who never clicked it" on={D(r, 'Never')} /> },
    { key: 'first', label: 'First Clicked', width: '140px', hideLap: true, hidePhone: true, value: (r) => r.first, cell: (r) => <LastStamp v={stampOr(r.first)} /> },
    { key: 'last', label: 'Last Clicked', width: '140px', hideLap: true, hidePhone: true, value: (r) => r.last, cell: (r) => <LastStamp v={stampOr(r.last)} /> },
  ];

  let body;
  if (err) body = <section className={k.cd}><ErrorState copy={errorCopy('failed')} onRetry={retry} /></section>;
  else if (load) body = <Skel lines={6} />;
  else if (!vm.any) body = <InsEmpty icon="r2Eye" title={C.clicks.empty(when)} />;
  else if (!vm.rows.length) body = <NoMatch clear={clear} />;
  else body = <Table label="Never Clicked" cols={cols} rows={vm.rows} rowKey={(r) => r.thing.id} onRow={(r) => D(r, 'All')()} defaultSort={{ key: 'by', dir: 'asc' }} empty={{ icon: 'r2Eye', title: C.clicks.empty(when) }} />;

  return (
    <div className={k.col}>
      <div className={`${s.filters} ${s.selects}`}>
        <Sel aria-label="Kind" value={f.kind ?? ''} onChange={(e) => set({ kind: (e.target.value || null) as InsightKind | null })}>
          <option value="">{C.clicks.allKinds}</option>
          {INSIGHT_KINDS.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </Sel>
        <Sel aria-label="Week" value={f.week ?? ''} onChange={(e) => set({ week: e.target.value === '' ? null : Number(e.target.value) })}>
          <option value="">{C.videos.allWeeks}</option>
          {vm.weeks.map((w) => (
            <option key={w} value={w}>
              Week {w}
            </option>
          ))}
        </Sel>
      </div>
      {body}
      <Footnote>
        <Stamp v={C.clicks.note(when)} />
      </Footnote>
    </div>
  );
}
