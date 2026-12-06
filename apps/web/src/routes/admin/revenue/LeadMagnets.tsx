import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { DEFAULT_LEAD_MAGNET_DAYS, LEAD_MAGNET_RANGES, leadMagnetRange } from '@ai/core/lead-magnets';
import type { LeadMagnetDays, LeadMagnetsReport, LeadSourceFilter } from '@ai/core/lead-magnets';
import { Icon } from '../../../components/Icon';
import { Button } from '../../../components/r2/Button';
import { Card } from '../../../components/r2/Card';
import { Page } from '../../../components/r2/Page';
import { Table } from '../../../components/r2/Table';
import type { Column } from '../../../components/r2/Table';
import { Bar, Pill, Sel, Skel, k } from '../../../components/r2/kit';
import { useNow } from '../../../data/hooks';
import { Denied } from '../../console/Denied';
import { LoadError } from '../../console/LoadError';
import { downloadCsv } from '../../console/download';
import { useConsoleGate } from '../../console/useConsoleGate';
import { useConsoleRecord } from '../../console/useConsoleData';
import { CHART_H, CHART_W, LEAD_MAGNETS_COPY as C, RANGE_OPTIONS, leadMagnetsCsv, leadMagnetsVM, rangeText, sourceSelectOptions } from './leadMagnets.vm';
import type { LeadMagnetsVM, LeadSkillVM, LeadSourceVM, LeadStatVM } from './leadMagnets.vm';
import s from './LeadMagnets.module.css';

// D-291: Revenue › Lead Magnets (`/admin/revenue/lead-magnets`), the five free skills' first-party funnel, laid out as
// Connor's approved mockup (`docs/mockups/lead-magnets/`, desktop 1440 and phone 390): the page's title and line, the
// date range (the last 30 days in Central Time by default; 7 and 90) and All Sources, Export CSV (built here from the
// report on the page), five figures, Visits vs. Sign-Ups, the Funnel beside Tracking Health, By Free Skill and Sources by
// UTM. Every figure is the API's (`GET /api/console/lead-magnets`, `usage.read`, test accounts left out); "Sample Data"
// shows only when the figures are the fixture's, never on the real API's.

const isDays = (v: number): v is LeadMagnetDays => LEAD_MAGNET_RANGES.some((r) => r.days === v);

/** A rate's figure with its bar, the mockup's inline conversion bar. */
function Rate({ text, pct }: { text: string; pct: number }) {
  return (
    <span className={s.rate}>
      <span className={s.rateBar} aria-hidden="true">
        <Bar pct={pct} />
      </span>
      <span className={k.tn}>{text}</span>
    </span>
  );
}

/** The kit's figure tile, with a shorter label on a phone where the full one would wrap (the mockup's "Later bought"). */
function Tile({ st }: { st: LeadStatVM }) {
  return (
    <div className={clsx(k.cd, k.stat)}>
      <span className={clsx(k.mu, k.stl)}>
        {st.short ? (
          <>
            <span className={s.labelWide}>{st.label}</span>
            <span className={s.labelPhone}>{st.short}</span>
          </>
        ) : (
          st.label
        )}
      </span>
      <span className={k.fig} data-number="">
        {st.value}
      </span>
      <span className={clsx(k.me, st.tone === 'ok' && k.toneOk)}>{st.sub}</span>
    </div>
  );
}

function Trend({ vm }: { vm: LeadMagnetsVM }) {
  const t = vm.trend;
  return (
    <Card title={C.trend} sub={t.sub} right={vm.sample ? <Pill tone="warn">{C.sample}</Pill> : null} pad={false}>
      <div className={s.trendBody}>
        <ul className={s.legend} aria-label="Totals">
          {t.series.map((x) => (
            <li key={x.key} className={s.legendItem}>
              <i className={clsx(s.dot, x.key === 'signups' ? s.dotSignups : s.dotVisits)} aria-hidden="true" />
              <span>{x.label}</span>
              <span className={clsx(k.w6, k.tn)}>{x.total}</span>
            </li>
          ))}
        </ul>
        <div className={s.plot}>
          <svg className={s.svg} viewBox={`0 0 ${CHART_W} ${CHART_H}`} preserveAspectRatio="none" role="img" aria-label={t.aria}>
            {t.grid.map((y) => (
              <line key={y} className={s.grid} x1={0} x2={CHART_W} y1={y} y2={y} vectorEffect="non-scaling-stroke" />
            ))}
            <path className={s.area} d={t.visitsArea} />
            <path className={s.lineVisits} d={t.visitsLine} vectorEffect="non-scaling-stroke" />
            <path className={s.lineSignups} d={t.signupsLine} vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
        <div className={s.ticks} aria-hidden="true">
          {t.ticks.map((x) => (
            <span
              key={x.key}
              className={clsx(s.tick, x.align === 'start' && s.tickStart, x.align === 'end' && s.tickEnd, !x.phone && s.tickWide)}
              style={{ left: `${x.at}%` }}
            >
              {x.label}
            </span>
          ))}
        </div>
      </div>
    </Card>
  );
}

function Funnel({ vm }: { vm: LeadMagnetsVM }) {
  return (
    <Card title={C.funnel} sub={C.funnelSub} pad={false}>
      <ol className={s.steps} aria-label={C.funnel}>
        {vm.steps.map((st) => (
          <li key={st.key} className={s.step}>
            <span className={clsx(k.w5, s.stepName)}>{st.label}</span>
            <span className={s.stepBar} aria-hidden="true">
              <i style={{ width: `${st.pct}%` }} />
            </span>
            <span className={clsx(k.tn, k.w6, s.stepN)}>{st.value}</span>
            <span className={s.stepNote}>{st.note}</span>
          </li>
        ))}
      </ol>
      <p className={s.overall}>{vm.overall}</p>
    </Card>
  );
}

function Tracking({ vm }: { vm: LeadMagnetsVM }) {
  const t = vm.tracking;
  return (
    <Card title={C.health} right={t.badge ? <Pill tone="warn">{t.badge}</Pill> : null} pad={false}>
      <ul className={s.checks}>
        {t.items.map((c) => (
          <li key={c.key} className={s.check}>
            <i className={clsx(s.dot, s.checkDot, c.tone === 'ok' ? s.dotOk : c.tone === 'warn' ? s.dotWarn : s.dotInfo)} aria-hidden="true" />
            <span className={s.checkText}>
              <span className={k.w5}>{c.name}</span>
              <span className={s.checkDetail}>{c.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function Component() {
  const gate = useConsoleGate('leadMagnets');
  const now = useNow();
  const [days, setDays] = useState<LeadMagnetDays>(DEFAULT_LEAD_MAGNET_DAYS);
  const [source, setSource] = useState<LeadSourceFilter>(null);
  const api = gate.kind === 'ready' ? gate.api : null;
  const rec = useConsoleRecord(api, (a) => a.leadMagnets(days, source), `lead-magnets:${days}:${source ?? ''}`);
  const report: LeadMagnetsReport | null = rec.data;
  const vm = useMemo(() => (report ? leadMagnetsVM(report, now) : null), [report, now]);
  // The filter's choices stay while another range or source loads.
  const [options, setOptions] = useState<readonly string[]>([]);
  useEffect(() => {
    if (report) setOptions(report.sourceOptions);
  }, [report]);
  const range = useMemo(() => rangeText(leadMagnetRange(days, now)), [days, now]);

  if (gate.kind === 'hidden') return null;
  if (gate.kind === 'denied') return <Denied what={C.title} role={gate.role} />;

  const skillCols: Column<LeadSkillVM>[] = [
    { key: 'skill', label: C.columns.skill, width: 'minmax(200px,2fr)', wrap: true, value: (r) => r.title, cell: (r) => <span className={k.w5}>{r.title}</span> },
    { key: 'visits', label: C.columns.visits, num: true, width: '80px', value: (r) => r.visitsN, cell: (r) => r.visits },
    { key: 'signups', label: C.columns.signups, num: true, width: '88px', value: (r) => r.signupsN, cell: (r) => r.signups },
    { key: 'rate', label: C.columns.rate, width: 'minmax(176px,1.2fr)', value: (r) => (r.visitsN > 0 ? r.signupsN / r.visitsN : -1), cell: (r) => <Rate text={r.rate} pct={r.rateN} /> },
    { key: 'opened', label: C.columns.opened, num: true, width: '80px', hideLap: true, value: (r) => r.openedN, cell: (r) => r.opened },
    { key: 'purchases', label: C.columns.followOn, num: true, width: '148px', value: (r) => r.purchasesN, cell: (r) => r.purchases },
  ];
  const sourceCols: Column<LeadSourceVM>[] = [
    { key: 'source', label: C.columns.source, mono: true, width: 'minmax(112px,0.9fr)', wrap: true, value: (r) => r.source },
    { key: 'medium', label: C.columns.medium, mono: true, width: 'minmax(96px,0.7fr)', wrap: true, value: (r) => r.medium },
    { key: 'campaign', label: C.columns.campaign, mono: true, width: 'minmax(200px,2.4fr)', wrap: true, value: (r) => r.campaign },
    { key: 'content', label: C.columns.content, mono: true, width: 'minmax(96px,0.8fr)', wrap: true, hideLap: true, value: (r) => r.content },
    { key: 'visits', label: C.columns.visits, num: true, width: '72px', value: (r) => r.visitsN, cell: (r) => r.visits },
    { key: 'signups', label: C.columns.signups, num: true, width: '80px', value: (r) => r.signupsN, cell: (r) => r.signups },
    { key: 'rate', label: C.columns.conversion, num: true, width: '96px', value: (r) => (r.visitsN > 0 ? r.signupsN / r.visitsN : -1), cell: (r) => r.rate },
    { key: 'purchases', label: C.columns.purchases, num: true, width: '88px', value: (r) => r.purchasesN, cell: (r) => r.purchases },
  ];
  const failure = gate.kind === 'error' ? { failure: gate.failure, retry: gate.retry } : rec.status === 'error' && rec.failure ? { failure: rec.failure, retry: rec.retry } : null;

  return (
    <Page>
      <div className={s.head}>
        <div className={s.headText}>
          <div className={s.titleRow}>
            <h2 className={s.title}>{C.title}</h2>
            {vm?.sample ? <Pill tone="warn">{C.sample}</Pill> : null}
          </div>
          <p className={s.desc}>{C.description}</p>
        </div>
        <Button
          header
          icon="r2Download"
          className={s.export}
          disabled={!report}
          onClick={() => {
            if (!report) return;
            const { csv, filename } = leadMagnetsCsv(report);
            downloadCsv(csv, filename);
          }}
        >
          {C.exportCsv}
        </Button>
      </div>
      <div className={s.filters}>
        <div className={s.picker}>
          <Icon name="r2Cal" size={16} strokeWidth={1.75} />
          <span className={s.pickerText} aria-hidden="true">
            {range}
          </span>
          <Icon name="r2Chevd" size={16} strokeWidth={1.75} />
          <select
            className={s.pickerSelect}
            aria-label={`${C.range}, ${range}`}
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
          </select>
        </div>
        <Sel aria-label={C.source} className={s.sources} value={source ?? ''} onChange={(e) => setSource(e.target.value === '' ? null : e.target.value)}>
          {sourceSelectOptions(options, source).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Sel>
      </div>
      {failure ? (
        <LoadError failure={failure.failure} retry={failure.retry} />
      ) : !vm ? (
        <Skel lines={8} />
      ) : (
        <>
          <div className={s.stats}>
            {vm.stats.map((st) => (
              <Tile key={st.key} st={st} />
            ))}
          </div>
          <Trend vm={vm} />
          <div className={s.pair}>
            <Funnel vm={vm} />
            <Tracking vm={vm} />
          </div>
          <Table title={C.bySkill} label={C.bySkill} cols={skillCols} rows={vm.skills} rowKey={(r) => r.key} empty={{ icon: 'r2Usage', title: C.noSources }} />
          <Table title={C.sources} label={C.sources} cols={sourceCols} rows={vm.sources} rowKey={(r) => r.key} empty={{ icon: 'r2Usage', title: C.noSources }} />
        </>
      )}
    </Page>
  );
}

export default Component;
