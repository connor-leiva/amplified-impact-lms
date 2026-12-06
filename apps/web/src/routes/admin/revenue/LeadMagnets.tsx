import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { DEFAULT_LEAD_MAGNET_DAYS, LEAD_MAGNET_RANGES } from '@ai/core/lead-magnets';
import type { LeadMagnetDays } from '@ai/core/lead-magnets';
import { Card } from '../../../components/r2/Card';
import { Page } from '../../../components/r2/Page';
import { Status } from '../../../components/r2/Status';
import { Table } from '../../../components/r2/Table';
import type { Column } from '../../../components/r2/Table';
import { Bar, PageHead, Pill, Sel, Skel, Stat, k } from '../../../components/r2/kit';
import { useNow } from '../../../data/hooks';
import { Denied } from '../../console/Denied';
import { LoadError } from '../../console/LoadError';
import { useConsoleGate } from '../../console/useConsoleGate';
import { useConsoleRecord } from '../../console/useConsoleData';
import { LEAD_MAGNETS_COPY as C, RANGE_OPTIONS, leadMagnetsVM } from './leadMagnets.vm';
import type { LeadChartVM, LeadSkillVM, LeadSourceVM } from './leadMagnets.vm';
import s from './LeadMagnets.module.css';

// D-290: Revenue › Lead Magnets (`/admin/revenue/lead-magnets`), the five free skills' first-party funnel. The Range
// select (the last 30 days in Central Time by default), six figures, visits and sign-ups per day, the funnel (visit,
// sign-up, guide open or download, purchase), By Skill, Sources by UTM and Tracking Health. Every figure is the API's
// (`GET /api/console/lead-magnets`, `usage.read`, test accounts left out); "Sample Data" shows only when the figures are
// the fixture's, never on the real API's.

const isDays = (v: number): v is LeadMagnetDays => LEAD_MAGNET_RANGES.some((r) => r.days === v);

function DayChart({ chart, tone, first, last }: { chart: LeadChartVM; tone: 'visits' | 'signups'; first: string; last: string }) {
  return (
    <div className={s.series}>
      <div className={clsx(k.row, k.nw)}>
        <span className={k.w5}>{chart.label}</span>
        <span className={k.sp} />
        <span className={clsx(k.tn, k.w6)}>{chart.total}</span>
      </div>
      <div className={clsx(s.chart, tone === 'signups' && s.signups)} role="img" aria-label={chart.aria}>
        {chart.bars.map((b) => (
          <i key={b.key} className={clsx(b.low && s.low)} style={{ height: `${b.pct}%` }} />
        ))}
      </div>
      <div className={clsx(k.row, k.nw, k.me, k.mo)} aria-hidden="true">
        <span>{first}</span>
        <span className={k.sp} />
        <span>{last}</span>
      </div>
    </div>
  );
}

export function Component() {
  const gate = useConsoleGate('leadMagnets');
  const now = useNow();
  const [days, setDays] = useState<LeadMagnetDays>(DEFAULT_LEAD_MAGNET_DAYS);
  const api = gate.kind === 'ready' ? gate.api : null;
  const rec = useConsoleRecord(api, (a) => a.leadMagnets(days), `lead-magnets:${days}`);
  const vm = useMemo(() => (rec.data ? leadMagnetsVM(rec.data, now) : null), [rec.data, now]);

  if (gate.kind === 'hidden') return null;
  if (gate.kind === 'denied') return <Denied what={C.title} role={gate.role} />;

  const skillCols: Column<LeadSkillVM>[] = [
    { key: 'skill', label: C.columns.skill, width: 'minmax(200px,2fr)', wrap: true, value: (r) => r.title, cell: (r) => <span className={k.w5}>{r.title}</span> },
    { key: 'visits', label: C.columns.visits, num: true, width: '88px', value: (r) => r.visitsN, cell: (r) => r.visits },
    { key: 'signups', label: C.columns.signups, num: true, width: '96px', value: (r) => r.signupsN, cell: (r) => r.signups },
    { key: 'rate', label: C.columns.rate, num: true, width: '128px', hideLap: true, value: (r) => (r.visitsN > 0 ? r.signupsN / r.visitsN : -1), cell: (r) => r.rate },
    { key: 'opened', label: C.columns.opened, num: true, width: '96px', value: (r) => r.openedN, cell: (r) => r.opened },
    { key: 'purchases', label: C.columns.purchases, num: true, width: '104px', value: (r) => r.purchasesN, cell: (r) => r.purchases },
    { key: 'paid', label: C.columns.paidRate, num: true, width: '128px', hideLap: true, value: (r) => (r.signupsN > 0 ? r.purchasesN / r.signupsN : -1), cell: (r) => r.paidRate },
  ];
  const sourceCols: Column<LeadSourceVM>[] = [
    { key: 'source', label: C.columns.source, width: 'minmax(140px,1.2fr)', wrap: true, value: (r) => r.source, cell: (r) => <span className={k.w5}>{r.source}</span> },
    { key: 'medium', label: C.columns.medium, width: 'minmax(96px,1fr)', wrap: true, value: (r) => r.medium },
    { key: 'campaign', label: C.columns.campaign, width: 'minmax(120px,1.2fr)', wrap: true, value: (r) => r.campaign },
    { key: 'content', label: C.columns.content, width: 'minmax(96px,1fr)', wrap: true, hideLap: true, value: (r) => r.content },
    { key: 'visits', label: C.columns.visits, num: true, width: '80px', value: (r) => r.visitsN, cell: (r) => r.visits },
    { key: 'signups', label: C.columns.signups, num: true, width: '88px', value: (r) => r.signupsN, cell: (r) => r.signups },
    { key: 'rate', label: C.columns.rate, num: true, width: '128px', hideLap: true, value: (r) => (r.visitsN > 0 ? r.signupsN / r.visitsN : -1), cell: (r) => r.rate },
    { key: 'purchases', label: C.columns.purchases, num: true, width: '96px', value: (r) => r.purchasesN, cell: (r) => r.purchases },
  ];
  const failure = gate.kind === 'error' ? { failure: gate.failure, retry: gate.retry } : rec.status === 'error' && rec.failure ? { failure: rec.failure, retry: rec.retry } : null;

  return (
    <Page>
      <PageHead
        title={C.title}
        description={C.description}
        right={
          <>
            {vm?.sample ? <Pill tone="info">{C.sample}</Pill> : null}
            <Sel
              aria-label={C.range}
              value={String(days)}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (isDays(v)) setDays(v);
              }}
            >
              {RANGE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Sel>
          </>
        }
      />
      {failure ? (
        <LoadError failure={failure.failure} retry={failure.retry} />
      ) : !vm ? (
        <Skel lines={8} />
      ) : (
        <>
          <div className={s.st2}>
            {vm.stats.map((st) => (
              <Stat key={st.key} label={st.label} value={st.value} sub={st.sub} />
            ))}
          </div>
          <Card title={C.trend} sub={vm.range}>
            <div className={s.trend}>
              <DayChart chart={vm.visits} tone="visits" first={vm.first} last={vm.last} />
              <DayChart chart={vm.signups} tone="signups" first={vm.first} last={vm.last} />
            </div>
          </Card>
          <div className={s.pair}>
            <Card title={C.funnel} sub={vm.range}>
              <ol className={s.funnel} aria-label={C.funnel}>
                {vm.steps.map((st) => (
                  <li key={st.key} className={s.step}>
                    <span className={clsx(k.w5, s.stepName)}>{st.label}</span>
                    <span className={s.stepBar}>
                      <Bar pct={st.pct} />
                    </span>
                    <span className={clsx(k.tn, k.w6, s.stepN)}>{st.value}</span>
                    <span className={clsx(k.me, s.stepNote)}>{st.note ?? ''}</span>
                  </li>
                ))}
              </ol>
            </Card>
            <Card title={C.health} sub={vm.since}>
              <ul className={s.checks}>
                {vm.checks.map((c) => (
                  <li key={c.key} className={s.check}>
                    <span className={clsx(k.row, k.nw)}>
                      <span className={k.w5}>{c.label}</span>
                      <span className={k.sp} />
                      <Status tone={c.tone}>{c.toneLabel}</Status>
                    </span>
                    <span className={k.me}>{c.detail}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </>
      )}
      {vm && !failure ? (
        <>
          <Table
            title={C.bySkill}
            label={C.bySkill}
            cols={skillCols}
            rows={vm.skills}
            rowKey={(r) => r.key}
            empty={{ icon: 'r2Usage', title: C.noSources }}
          />
          <Table
            title={C.sources}
            label={C.sources}
            cols={sourceCols}
            rows={vm.sources}
            rowKey={(r) => r.key}
            empty={{ icon: 'r2Usage', title: C.noSources }}
          />
          <div className={clsx(k.col, k.colS)}>
            <p className={k.me}>{C.notes.opens}</p>
            <p className={k.me}>{C.notes.purchases}</p>
            <p className={k.me}>{C.notes.sources}</p>
          </div>
        </>
      ) : null}
    </Page>
  );
}

export default Component;
