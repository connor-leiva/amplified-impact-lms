import clsx from 'clsx';
import { useState } from 'react';
import { NO_USAGE_FILTERS, stampOr, usageVM } from '@ai/core/cohort-insights';
import type { UsageFilters, UsageRowVM } from '@ai/core/cohort-insights';
import { Card } from '../../../../components/r2/Card';
import { Table } from '../../../../components/r2/Table';
import type { Column } from '../../../../components/r2/Table';
import { ErrorState, Find, Pill, Sel, Skel, Stamp, k } from '../../../../components/r2/kit';
import { errorCopy } from '../../../console/console.vm';
import type { InsApi } from './api';
import { INS_COPY as C, whenOr } from './insights.vm';
import { DayBars, Footnote, InsEmpty, LastStamp, NoMatch, NumLk } from './parts';
import s from './Insights.module.css';

// D-278, spec § 12.8: Usage. Who comes back? `usage_daily` and `skill_opens_daily`, by program day (Central). Fewest
// sign-ins first. Lesson Plays read zero until PR 2 writes them.

export function UsageView({ api }: { api: InsApi }) {
  const { m, open, load, err, retry, phone } = api;
  const [f, setF] = useState<UsageFilters>(NO_USAGE_FILTERS);
  const set = (p: Partial<UsageFilters>) => setF((x) => ({ ...x, ...p }));
  const clear = () => setF(NO_USAGE_FILTERS);
  const vm = usageVM(m, f);
  const byDay = new Map(vm.days.map((d) => [d.day, d]));
  const L = (r: UsageRowVM) => () => open({ k: 'learner', id: r.learner.id });
  const cols: Column<UsageRowVM>[] = [
    {
      key: 'n',
      label: 'Learner',
      width: 'minmax(190px,1.5fr)',
      value: (r) => r.learner.name,
      cell: (r) => (
        <span className={clsx(k.w5, k.el)}>
          {r.learner.name}
          {r.learner.test ? (
            <>
              {' '}
              <Pill>Test</Pill>
            </>
          ) : null}
        </span>
      ),
    },
    { key: 'team', label: 'Team', width: 'minmax(130px,1fr)', hideLap: true, hidePhone: true, value: (r) => r.learner.team, cell: (r) => <span className={clsx(k.el, k.s2)}>{r.learner.team}</span> },
    { key: 'si', label: 'Sign-Ins', width: '72px', value: (r) => r.signIns, cell: (r) => <NumLk v={r.signIns} on={L(r)} /> },
    { key: 'sj', label: 'Session Joins', width: '96px', value: (r) => r.joins, cell: (r) => <NumLk v={r.joins} on={L(r)} /> },
    { key: 'sg', label: 'Skill Guide Opens', width: '120px', hideLap: true, value: (r) => r.guideOpens, cell: (r) => <NumLk v={r.guideOpens} on={L(r)} /> },
    { key: 'lp', label: 'Lesson Plays', width: '92px', value: (r) => r.lessonPlays, cell: (r) => <NumLk v={r.lessonPlays} on={L(r)} /> },
    { key: 'last', label: 'Last Sign-In', width: '140px', value: (r) => r.learner.lastSignIn ?? 0, cell: (r) => <LastStamp v={stampOr(r.learner.lastSignIn)} /> },
  ];
  let body;
  if (err) body = <section className={k.cd}><ErrorState copy={errorCopy('failed')} onRetry={retry} /></section>;
  else if (load) body = <Skel lines={4} />;
  else if (vm.none) body = <InsEmpty icon="r2Usage" title={C.usage.empty} />;
  else if (!vm.rows.length) body = <NoMatch clear={clear} />;
  else
    body = (
      <>
        <Card title={C.usage.chart} sub={C.usage.chartSub}>
          <div className={s.legend}>
            <span className={s.lg}>
              <i className={s.for} />
              {C.usage.signIns}
            </span>
            <span className={s.lg}>
              <i className={s.info} />
              {C.usage.lessonPlays}
            </span>
          </div>
          <DayBars
            days={vm.days.map((d) => d.day)}
            label="Sign-ins and lesson plays by day"
            phone={phone}
            series={[
              { label: C.usage.signIns, tone: 'for', unit: 'sign-ins', v: (d) => byDay.get(d)?.signIns ?? 0 },
              { label: C.usage.lessonPlays, tone: 'info', unit: 'lesson plays', v: (d) => byDay.get(d)?.lessonPlays ?? 0 },
            ]}
            onDay={(day) => open({ k: 'usage', day })}
          />
        </Card>
        <Table label="Usage" cols={cols} rows={vm.rows} rowKey={(r) => r.learner.id} onRow={(r) => L(r)()} defaultSort={{ key: 'si', dir: 'asc' }} empty={{ icon: 'r2Usage', title: C.usage.empty }} />
      </>
    );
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
      </div>
      {body}
      <Footnote>
        <Stamp v={C.usage.note(whenOr(m.lessonPlaysSince))} />
      </Footnote>
    </div>
  );
}
