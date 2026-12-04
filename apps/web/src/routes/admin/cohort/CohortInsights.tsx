import clsx from 'clsx';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { NO_PEOPLE_FILTERS, adminStamp, insightsModel, insightsTiles, minutesLabel, rangeLabel } from '@ai/core';
import type { InsightsClicks, InsightsData, InsightsTime, InsightsVideos, InsightsRange, PeopleFilter, PeopleFilters } from '@ai/core';
import { Page } from '../../../components/r2/Page';
import { PageHead, Sel, Stamp, Stat, Tabs, k } from '../../../components/r2/kit';
import { useDb, useNow } from '../../../data/hooks';
import { useViewportWidth } from '../../../shell/hooks';
import type { DrawerItem, InsApi } from './insights/api';
import { InsightsDrawer } from './insights/Drawers';
import { INS_COPY as C, RANGE_OPTS, VIEW_TABS, fixtureInsights, readAddress, writeAddress } from './insights/insights.vm';
import type { InsightsAddress } from './insights/insights.vm';
import { PeopleView } from './insights/PeopleView';
import { StepsView } from './insights/StepsView';
import { ClicksView } from './insights/ClicksView';
import { TimeView } from './insights/TimeView';
import { UsageView } from './insights/UsageView';
import { VideosView } from './insights/VideosView';
import s from './insights/Insights.module.css';

// D-278 (Learner Insights, SPEC-learner-insights.md § 12): Cohort › Insights (`/admin/cohort/:cohortId/insights`), the
// mockup's `CohortInsights` (handoff/admin-mockup/insights-screens.jsx). Four tiles, six views on a segmented control
// (`?view=`), a Range (`?range=`) and a Show Test Accounts switch, and a drawer from any learner row or number.
//
// Videos, Steps and People read staff's snapshot (progress, checks, video progress); Usage reads
// `GET /api/console/insights/:cohortId/usage` once for the whole cohort, and the Range narrows it here. Never Clicked and
// Steps' Opened read `.../clicks` (D-280). Time, People's time and the Time Per Learner tile read `.../time` (D-282).
// Nothing here writes.

const FIXTURE = import.meta.env.VITE_DATA_SOURCE === 'fixture';

type Load = { kind: 'loading' } | { kind: 'ready'; data: InsightsData } | { kind: 'failed' };

async function readInsights(cohortId: string): Promise<InsightsData> {
  const get = async <T,>(path: string): Promise<T> => {
    const res = await fetch(`/api/console/insights/${encodeURIComponent(cohortId)}/${path}`, { credentials: 'include', headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(String(res.status));
    return (await res.json()) as T;
  };
  const [summary, usage, clicks, videos, time] = await Promise.all([
    get<InsightsData['summary']>('summary'),
    get<InsightsData['usage']>('usage?range=cohort'),
    get<InsightsClicks>('clicks'),
    get<InsightsVideos>('videos'),
    get<InsightsTime>('time?range=cohort'),
  ]);
  return { summary, usage, clicks, videos, time };
}

export function Component() {
  const { cohortId = '' } = useParams();
  const db = useDb();
  const now = useNow(60_000);
  const phone = useViewportWidth() < 768;
  const [search, setSearch] = useSearchParams();
  const addr = readAddress(search);
  const go = (p: Partial<InsightsAddress>) => setSearch(writeAddress({ ...addr, ...p }), { replace: true });
  const co = db.cohorts.find((c) => c.id === cohortId) ?? null;
  const [test, setTest] = useState(false);
  const [people, setPeople] = useState<PeopleFilters>(NO_PEOPLE_FILTERS);
  const [stack, setStack] = useState<DrawerItem[]>([]);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (FIXTURE) {
      setLoad({ kind: 'ready', data: fixtureInsights(db, cohortId, now) });
      return;
    }
    let alive = true;
    setLoad({ kind: 'loading' });
    readInsights(cohortId).then(
      (data) => alive && setLoad({ kind: 'ready', data }),
      () => alive && setLoad({ kind: 'failed' }),
    );
    return () => {
      alive = false;
    };
    // `now` moves each minute; the read is the cohort's, once per visit (and per Retry).
  }, [cohortId, tries, db]);

  const data = load.kind === 'ready' ? load.data : null;
  const m = useMemo(() => insightsModel({ db, cohortId, now, range: addr.range, showTest: test, data }), [db, cohortId, now, addr.range, test, data]);
  const tiles = useMemo(() => insightsTiles(m), [m]);
  const retry = useCallback(() => setTries((n) => n + 1), []);
  if (!co) return null;

  const open = (d: DrawerItem) => setStack([d]);
  const toPeople = (pf: PeopleFilter | null, extra: { q?: string; team?: string } = {}) => {
    setPeople({ q: extra.q ?? '', team: extra.team ?? null, pf });
    setStack([]);
    go({ view: 'people' });
  };
  const api: InsApi = { m, phone, load: false, err: false, retry, open, toPeople };
  const usageApi: InsApi = { ...api, load: load.kind === 'loading', err: load.kind === 'failed' };

  return (
    <Page>
      <PageHead title="Insights" />
      <div className={s.head}>
        <span className={k.me}>
          {C.trackingStarted} {m.trackingStartedAt ? <Stamp v={adminStamp(m.trackingStartedAt)} /> : C.notStarted}
        </span>
        <div className={s.right}>
          <Sel aria-label={C.range} value={addr.range} onChange={(e) => go({ range: e.target.value as InsightsRange })}>
            {RANGE_OPTS.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Sel>
          <label className={s.tsw}>
            <input type="checkbox" role="switch" aria-checked={test} checked={test} onChange={(e) => setTest(e.target.checked)} />
            <span>{C.showTest}</span>
          </label>
        </div>
      </div>
      <div className={s.tiles}>
        <Stat label={C.tiles.active.label} value={`${tiles.active} of ${tiles.n}`} sub={C.tiles.active.sub} onClick={() => toPeople({ k: 'active' })} />
        <Stat label={C.tiles.video.label} value={`${tiles.videoAvg}%`} sub={C.tiles.video.sub} onClick={() => go({ view: 'videos', by: 'learner' })} />
        <Stat label={C.tiles.time.label} value={minutesLabel(tiles.timeMedian)} sub={C.tiles.time.sub(rangeLabel(addr.range))} onClick={() => go({ view: 'time' })} />
        <Stat label={C.tiles.quiet.label} value={String(tiles.quiet)} sub={C.tiles.quiet.sub} onClick={() => toPeople({ k: 'quiet' })} />
      </div>
      <Tabs label={C.views} phone={phone} value={addr.view} onChange={(v) => go({ view: v })} tabs={VIEW_TABS} />
      <div className={clsx(k.col)}>
        {addr.view === 'videos' ? <VideosView api={api} by={addr.by} setBy={(by) => go({ by })} /> : null}
        {addr.view === 'steps' ? <StepsView api={api} rows={addr.rows} setRows={(rows) => go({ rows })} /> : null}
        {addr.view === 'time' ? <TimeView api={usageApi} /> : null}
        {addr.view === 'people' ? <PeopleView api={api} f={people} setF={setPeople} /> : null}
        {addr.view === 'clicks' ? <ClicksView api={usageApi} /> : null}
        {addr.view === 'usage' ? <UsageView api={usageApi} /> : null}
      </div>
      {stack.length ? (
        <InsightsDrawer
          key={stack.length}
          m={m}
          cohortName={co.name}
          stack={stack}
          phone={phone}
          push={(d) => setStack((x) => [...x, d])}
          back={() => setStack((x) => x.slice(0, -1))}
          close={() => setStack([])}
        />
      ) : null}
    </Page>
  );
}

export default Component;
