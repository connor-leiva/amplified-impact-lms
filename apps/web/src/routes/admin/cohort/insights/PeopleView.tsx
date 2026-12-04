import clsx from 'clsx';
import { minutesLabel, peopleFilterLabel, peopleVM, stampOr } from '@ai/core/cohort-insights';
import type { PeopleFilters, PeopleRowVM } from '@ai/core/cohort-insights';
import type { TimelineChip } from '@ai/core/cohort-insights-timeline';
import { Icon } from '../../../../components/Icon';
import { Table } from '../../../../components/r2/Table';
import type { Column } from '../../../../components/r2/Table';
import { ErrorState, Find, Sel, Stamp, k } from '../../../../components/r2/kit';
import { errorCopy } from '../../../console/console.vm';
import p from '../../people/People.module.css';
import type { InsApi } from './api';
import { INS_COPY as C, whenOr } from './insights.vm';
import { Footnote, InsEmpty, LastStamp, LearnerTwo, NoMatch, NumLk } from './parts';
import s from './Insights.module.css';

// D-278, spec § 12.5: People. Who is engaged, who is quiet? Quietest first. Time In Range and Time Total come from the
// heartbeat (D-282) and Clicked with PR 6; until then the columns that have data are drawn.

export function PeopleView({ api, f, setF }: { api: InsApi; f: PeopleFilters; setF: (f: PeopleFilters) => void }) {
  const { m, open, load, err, retry } = api;
  const set = (x: Partial<PeopleFilters>) => setF({ ...f, ...x });
  const clear = () => setF({ q: '', team: null, pf: null });
  const vm = peopleVM(m, f);
  const other = f.pf && f.pf.k !== 'quiet' && f.pf.k !== 'attention' ? peopleFilterLabel(m, f.pf) : null;
  const L = (r: PeopleRowVM, chips?: readonly TimelineChip[]) => () => open({ k: 'learner', id: r.learner.id, ...(chips ? { chips } : {}) });
  const chip = (key: 'quiet' | 'attention', label: string, n: number) => {
    const on = f.pf?.k === key;
    return (
      <button type="button" className={clsx(p.ch, on && p.on)} aria-pressed={on} onClick={() => set({ pf: on ? null : { k: key } })}>
        {label}
        {!load && !err ? (
          <span className={p.chn} data-number="">
            {n}
          </span>
        ) : null}
      </button>
    );
  };
  const cols: Column<PeopleRowVM>[] = [
    { key: 'n', label: 'Learner', width: 'minmax(200px,1.6fr)', value: (r) => r.learner.name, cell: (r) => <LearnerTwo l={r.learner} /> },
    { key: 'last', label: 'Last Active', width: '140px', value: (r) => r.learner.lastActive, cell: (r) => <LastStamp v={stampOr(r.learner.lastActive)} /> },
    { key: 'tin', label: 'Time In Range', width: '104px', value: (r) => r.minIn, cell: (r) => <NumLk v={minutesLabel(r.minIn)} on={L(r, ['Time'])} /> },
    { key: 'ttot', label: 'Time Total', width: '92px', hideLap: true, hidePhone: true, value: (r) => r.minTotal, cell: (r) => <NumLk v={minutesLabel(r.minTotal)} on={L(r, ['Time'])} /> },
    { key: 'v', label: 'Videos', width: '124px', value: (r) => r.facts.videosFinished, cell: (r) => <NumLk v={`${r.facts.videosFinished} of ${r.facts.videosTotal} finished`} on={L(r, ['Watching'])} /> },
    { key: 'd', label: 'Steps Done', width: '92px', value: (r) => r.facts.stepsDone, cell: (r) => <NumLk v={`${r.facts.stepsDone} of ${r.facts.stepsTotal}`} on={L(r, ['Steps'])} /> },
    { key: 'clk', label: 'Clicked', width: '84px', hideLap: true, hidePhone: true, value: (r) => r.clicked, cell: (r) => <NumLk v={`${r.clicked} of ${r.things}`} on={L(r, ['Clicks'])} /> },
  ];
  let body;
  if (err) body = <section className={k.cd}><ErrorState copy={errorCopy('failed')} onRetry={retry} /></section>;
  else if (load) body = <Table label="People" cols={cols} rows={[]} rowKey={(r) => r.learner.id} loading empty={{ icon: 'r2Learners', title: C.people.empty }} />;
  else if (!m.learners.length) body = <InsEmpty icon="r2Learners" title={C.people.empty} />;
  else if (!vm.rows.length) body = <NoMatch clear={clear} />;
  else body = <Table label="People" cols={cols} rows={vm.rows} rowKey={(r) => r.learner.id} onRow={(r) => L(r)()} defaultSort={{ key: 'last', dir: 'asc' }} empty={{ icon: 'r2Learners', title: C.people.empty }} />;
  return (
    <div className={k.col}>
      <div className={s.filters}>
        <Find value={f.q} onChange={(q) => set({ q })} placeholder={C.people.find} />
        <Sel aria-label="Team" value={f.team ?? ''} onChange={(e) => set({ team: e.target.value || null })}>
          <option value="">{C.people.allTeams}</option>
          {vm.teams.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Sel>
        <div className={p.chs} role="group" aria-label="Show">
          {chip('quiet', C.people.quiet, vm.quiet)}
          {chip('attention', C.people.attention, vm.attention)}
          {other ? (
            <button type="button" className={clsx(p.ch, p.on)} aria-label={`Remove the filter ${other}`} onClick={() => set({ pf: null })}>
              {other}
              <Icon name="r2X" size={12} strokeWidth={1.75} />
            </button>
          ) : null}
        </div>
      </div>
      {body}
      <Footnote>
        <Stamp v={C.people.note(whenOr(m.trackingStartedAt))} />
      </Footnote>
    </div>
  );
}
