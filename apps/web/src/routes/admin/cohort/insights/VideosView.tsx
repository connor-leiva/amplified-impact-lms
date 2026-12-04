import { useState } from 'react';
import { NO_VIDEO_FILTERS, PATH_LABEL, stampOr, videoWhere, videosVM } from '@ai/core/cohort-insights';
import type { InsightsPath, VideoFilters, VideoLearnerRowVM, VideoRowVM, VideoStatus } from '@ai/core/cohort-insights';
import { Bar, ErrorState, Find, Sel, Skel, Stamp, Two, k } from '../../../../components/r2/kit';
import { Table } from '../../../../components/r2/Table';
import type { Column } from '../../../../components/r2/Table';
import { errorCopy } from '../../../console/console.vm';
import { Seg } from '../parts';
import type { InsApi } from './api';
import { INS_COPY as C, whenOr } from './insights.vm';
import { Footnote, InsEmpty, LastStamp, NoMatch, NumLk } from './parts';
import s from './Insights.module.css';

// D-278, spec § 12.2: Videos. Are they watching, and how much? By Video (Not Started, most first) or By Learner (Average
// Watched, least first). A video's row opens who can see it; a learner's opens their drawer.

const STATUSES: readonly VideoStatus[] = ['Not Started', 'Partial', 'Finished'];

export function VideosView({ api, by, setBy }: { api: InsApi; by: 'video' | 'learner'; setBy: (v: 'video' | 'learner') => void }) {
  const { m, open, load, err, retry } = api;
  const [f, setF] = useState<VideoFilters>(NO_VIDEO_FILTERS);
  const set = (p: Partial<VideoFilters>) => setF((x) => ({ ...x, ...p }));
  const clear = () => setF(NO_VIDEO_FILTERS);
  const vm = videosVM(m, f);
  const rows = by === 'video' ? vm.byVideo : vm.byLearner;
  const weeks = m.weeks.filter((w) => w.open);

  const byVideo: Column<VideoRowVM>[] = [
    { key: 'v', label: 'Video', width: 'minmax(220px,2fr)', value: (r) => r.video.title, cell: (r) => <Two a={r.video.title} b={videoWhere(r.video)} /> },
    { key: 's', label: 'Started', width: '88px', value: (r) => r.started, cell: (r) => <NumLk v={`${r.started} of ${r.n}`} title="Opens who started it" on={() => open({ k: 'video', key: r.video.key, st: 'Started' })} /> },
    { key: 'fin', label: 'Finished', width: '88px', value: (r) => r.finished, cell: (r) => <NumLk v={`${r.finished} of ${r.n}`} title="Opens who finished it" on={() => open({ k: 'video', key: r.video.key, st: 'Finished' })} /> },
    {
      key: 'med',
      label: 'Median Watched',
      width: '168px',
      value: (r) => r.median,
      cell: (r) => (
        <span className={s.pbar}>
          <Bar pct={r.median} />
          <NumLk v={`${Math.round(r.median)}%`} title="Opens everyone's watched percent" on={() => open({ k: 'video', key: r.video.key, st: 'All' })} />
        </span>
      ),
    },
    { key: 'ns', label: 'Not Started', width: '100px', value: (r) => r.notStarted, cell: (r) => <NumLk v={r.notStarted} title="Opens who hasn't started it" on={() => open({ k: 'video', key: r.video.key, st: 'Not Started' })} /> },
    { key: 'last', label: 'Last Watched', width: '150px', hideLap: true, hidePhone: true, value: (r) => r.lastAt, cell: (r) => <LastStamp v={stampOr(r.lastAt)} /> },
  ];
  const toLearner = (r: VideoLearnerRowVM) => () => open({ k: 'learner', id: r.learner.id });
  const byLearner: Column<VideoLearnerRowVM>[] = [
    { key: 'n', label: 'Learner', width: 'minmax(190px,1.4fr)', value: (r) => r.learner.name, cell: (r) => <span className={`${k.w5} ${k.el}`}>{r.learner.name}</span> },
    { key: 'team', label: 'Team', width: 'minmax(160px,1fr)', hideLap: true, hidePhone: true, value: (r) => r.learner.team, cell: (r) => <span className={`${k.el} ${k.s2}`}>{r.learner.team}</span> },
    { key: 's', label: 'Videos Started', width: '120px', value: (r) => r.started, cell: (r) => <NumLk v={`${r.started} of ${r.n}`} on={toLearner(r)} /> },
    { key: 'fin', label: 'Videos Finished', width: '124px', value: (r) => r.finished, cell: (r) => <NumLk v={r.finished} on={toLearner(r)} /> },
    {
      key: 'avg',
      label: 'Average Watched',
      width: '168px',
      value: (r) => r.avg,
      cell: (r) => (
        <span className={s.pbar}>
          <Bar pct={r.avg} />
          <NumLk v={`${Math.round(r.avg)}%`} on={toLearner(r)} />
        </span>
      ),
    },
    { key: 'last', label: 'Last Watched', width: '150px', hideLap: true, hidePhone: true, value: (r) => r.lastAt, cell: (r) => <LastStamp v={stampOr(r.lastAt)} /> },
  ];

  let body = null;
  if (err) body = <section className={k.cd}><ErrorState copy={errorCopy('failed')} onRetry={retry} /></section>;
  else if (load) body = <Skel lines={6} />;
  else if (vm.noneOpen) body = <InsEmpty icon="r2Play" title={C.videos.noneOpen} />;
  else if (vm.noPlays) body = <InsEmpty icon="r2Play" title={C.videos.noPlays} />;
  else if (!rows.length) body = <NoMatch clear={clear} />;

  return (
    <div className={`${k.col}`}>
      <div className={s.filters}>
        <Seg label="Videos" value={by} onChange={setBy} options={C.videos.modes} />
        <Sel aria-label="Week" value={f.week ?? ''} onChange={(e) => set({ week: e.target.value === '' ? null : Number(e.target.value) })}>
          <option value="">{C.videos.allWeeks}</option>
          {weeks.map((w) => (
            <option key={w.n} value={w.n}>
              Week {w.n}
            </option>
          ))}
        </Sel>
        <Sel aria-label="Path" value={f.path ?? ''} onChange={(e) => set({ path: (e.target.value || null) as InsightsPath | null })}>
          <option value="">{C.videos.allPaths}</option>
          {(['claude', 'chatgpt'] as const).map((p) => (
            <option key={p} value={p}>
              {PATH_LABEL[p]}
            </option>
          ))}
        </Sel>
        <Sel aria-label="Status" value={f.status ?? ''} onChange={(e) => set({ status: (e.target.value || null) as VideoStatus | null })}>
          <option value="">{C.videos.allStatuses}</option>
          {STATUSES.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </Sel>
        <Find value={f.q} onChange={(q) => set({ q })} placeholder={C.videos.find} />
      </div>
      {body ??
        (by === 'video' ? (
          <Table label="Videos by video" cols={byVideo} rows={vm.byVideo} rowKey={(r) => r.video.key} onRow={(r) => open({ k: 'video', key: r.video.key, st: 'All' })} empty={{ icon: 'r2Play', title: C.videos.noPlays }} />
        ) : (
          <Table label="Videos by learner" cols={byLearner} rows={vm.byLearner} rowKey={(r) => r.learner.id} onRow={(r) => open({ k: 'learner', id: r.learner.id })} empty={{ icon: 'r2Play', title: C.videos.noPlays }} />
        ))}
      <Footnote>
        <Stamp v={C.videos.note(whenOr(m.trackingStartedAt))} />
      </Footnote>
    </div>
  );
}
