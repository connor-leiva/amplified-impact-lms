import clsx from 'clsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { STEP_STATE_LABEL, clickDrawer, clockOf, dayShort, learnerFacts, learnerVideos, minutesLabel, rangeLabel, stampOr, stepLabel, usageDayVM, videoDrawerVM, videoWhere } from '@ai/core';
import type { InsLearner, InsVideo, InsVideoRec, InsightsModel, VideoDrawerFilter, VideoDrawerRowVM } from '@ai/core';
import { timeDrawerVM } from '@ai/core/cohort-insights-time';
import type { TimeDrawerOf, TimeDrawerRowVM } from '@ai/core/cohort-insights-time';
import { Button, ButtonLink } from '../../../../components/r2/Button';
import { Drawer } from '../../../../components/r2/Drawer';
import { Table } from '../../../../components/r2/Table';
import type { Column } from '../../../../components/r2/Table';
import { Bar, Pill, Stamp, Two, k } from '../../../../components/r2/kit';
import { personPath } from '../../../../shell/admin/addresses';
import { LinkFacts, Seg } from '../parts';
import type { DrawerItem } from './api';
import { INS_COPY as C, STATE_CLASS } from './insights.vm';
import { HGlyph, InsEmpty, LastStamp, LearnerTwo, NumLk } from './parts';
import s from './Insights.module.css';

// D-278: the drawer a row or a number opens (insights-screens.jsx's `InsDrawer`). A stack: a learner opened from a
// video's list comes back to the list. PR 1's learner drawer is their facts and their videos; PR 6 puts the timeline here.

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

const statusTone = (st: InsVideoRec['status']) => (st === 'Finished' ? 'ok' : st === 'Partial' ? 'info' : 'neutral');

export function InsightsDrawer({ m, cohortName, stack, push, back, close, phone }: { m: InsightsModel; cohortName: string; stack: readonly DrawerItem[]; push: (d: DrawerItem) => void; back: () => void; close: () => void; phone: boolean }) {
  const top = stack[stack.length - 1]!;
  const prev = stack.length > 1 ? stack[stack.length - 2]! : null;
  const who = (id: string) => m.learners.find((l) => l.id === id) ?? null;
  const video = (key: string) => m.videos.find((v) => v.key === key) ?? null;
  const stepOf = (key: string) => m.weeks.flatMap((w) => w.steps).find((x) => x.key === key) ?? null;
  const timeTitle = (o: TimeDrawerOf): string => (o.what === 'day' ? dayShort(o.day) : o.what === 'step' ? (stepOf(o.step)?.title ?? '') : o.surface);
  const titleOf = (d: DrawerItem): string =>
    d.k === 'learner'
      ? (who(d.id)?.name ?? '')
      : d.k === 'video'
        ? (video(d.key)?.title ?? '')
        : d.k === 'thing'
          ? (m.things.find((t) => t.id === d.id)?.label ?? '')
          : d.k === 'time'
            ? timeTitle(d.of)
            : dayShort(d.day);
  const backBtn = prev ? (
    <Button kind="quiet" icon="r2Back" className={k.back} onClick={back}>
      {titleOf(prev)}
    </Button>
  ) : null;
  const toL = (l: InsLearner) => () => push({ k: 'learner', id: l.id });

  if (top.k === 'learner') {
    const l = who(top.id);
    if (!l) return null;
    return (
      <Drawer
        title={l.name}
        description={`${l.team} · ${cohortName}`}
        leading={<span className={k.av}>{initials(l.name)}</span>}
        width={520}
        onClose={close}
        foot={
          <ButtonLink to={personPath(l.id)} kind="secondary">
            {C.drawer.openPerson}
          </ButtonLink>
        }
      >
        {backBtn}
        <LearnerBody m={m} l={l} at={top.at} phone={phone} />
      </Drawer>
    );
  }

  if (top.k === 'usage') {
    const rows = usageDayVM(m, top.day);
    const cols: Column<(typeof rows)[number]>[] = [
      { key: 'n', label: 'Learner', width: 'minmax(170px,1.6fr)', value: (x) => x.learner.name, cell: (x) => <LearnerTwo l={x.learner} /> },
      { key: 'si', label: 'Sign-Ins', width: '80px', value: (x) => x.signIns, cell: (x) => <NumLk v={x.signIns} on={toL(x.learner)} /> },
      { key: 'lp', label: 'Lesson Plays', width: '100px', value: (x) => x.lessonPlays, cell: (x) => <NumLk v={x.lessonPlays} on={toL(x.learner)} /> },
    ];
    return (
      <Drawer title={dayShort(top.day)} description={C.usage.dayDesc} width={720} onClose={close}>
        {backBtn}
        {rows.length ? <Table label={dayShort(top.day)} cols={cols} rows={rows} rowKey={(x) => x.learner.id} onRow={(x) => toL(x.learner)()} empty={{ icon: 'r2Search', title: C.drawer.noOne }} /> : <InsEmpty icon="r2Search" title={C.drawer.noOne} />}
      </Drawer>
    );
  }

  if (top.k === 'time') {
    const o = top.of;
    const rows = timeDrawerVM(m, o);
    const step = o.what === 'step' ? stepOf(o.step) : null;
    const desc = o.what === 'day' ? C.time.dayDesc : o.what === 'step' ? `${step ? stepLabel(step) : ''} · ${rangeLabel(m.range)}` : `Surface · ${rangeLabel(m.range)}`;
    const cols: Column<TimeDrawerRowVM>[] = [
      { key: 'n', label: 'Learner', width: 'minmax(170px,1.6fr)', value: (x) => x.learner.name, cell: (x) => <LearnerTwo l={x.learner} /> },
      { key: 'min', label: 'Active Time', width: '104px', value: (x) => x.min, cell: (x) => <NumLk v={minutesLabel(x.min)} on={toL(x.learner)} /> },
      { key: 'watch', label: 'Of Which Watching', width: '136px', hidePhone: true, value: (x) => x.watch, cell: (x) => (x.watch ? <NumLk v={minutesLabel(x.watch)} on={toL(x.learner)} /> : 'None') },
    ];
    return (
      <Drawer title={timeTitle(o)} description={desc} width={720} onClose={close}>
        {backBtn}
        {rows.length ? <Table label={timeTitle(o)} cols={cols} rows={rows} rowKey={(x) => x.learner.id} onRow={(x) => toL(x.learner)()} empty={{ icon: 'r2Search', title: C.drawer.noOne }} /> : <InsEmpty icon="r2Search" title={C.drawer.noOne} />}
      </Drawer>
    );
  }

  if (top.k === 'thing') return <ThingDrawer key={top.id} m={m} id={top.id} st0={top.st} backBtn={backBtn} push={push} close={close} />;

  const v = video(top.key);
  if (!v) return null;
  return <VideoDrawer key={top.key} m={m} v={v} st0={top.st} backBtn={backBtn} push={push} close={close} />;
}

function VideoDrawer({ m, v, st0, backBtn, push, close }: { m: InsightsModel; v: InsVideo; st0: VideoDrawerFilter; backBtn: ReactNode; push: (d: DrawerItem) => void; close: () => void }) {
  const [st, setSt] = useState<VideoDrawerFilter>(st0);
  const rows = videoDrawerVM(m, v.key, st);
  const toL = (x: VideoDrawerRowVM) => () => push({ k: 'learner', id: x.learner.id });
  const cols: Column<VideoDrawerRowVM>[] = [
    { key: 'n', label: 'Learner', width: 'minmax(170px,1.6fr)', value: (x) => x.learner.name, cell: (x) => <LearnerTwo l={x.learner} /> },
    {
      key: 'w',
      label: 'Watched',
      width: '128px',
      value: (x) => x.rec.pct,
      cell: (x) => (
        <span className={s.pbar}>
          <Bar pct={x.rec.pct} />
          <NumLk v={`${x.rec.pct}%`} on={toL(x)} />
        </span>
      ),
    },
    { key: 'far', label: 'Furthest Point', width: '104px', hidePhone: true, value: (x) => x.rec.far ?? 0, cell: (x) => <span className={k.tn}>{x.rec.far ? clockOf(x.rec.far) : 'None'}</span> },
    // D-281: visits, once the merged watch rows are read.
    ...(rows.some((x) => x.rec.visits !== null) ? [{ key: 'vis', label: 'Visits', width: '56px', value: (x: VideoDrawerRowVM) => x.rec.visits ?? 0, cell: (x: VideoDrawerRowVM) => <NumLk v={x.rec.visits ?? 0} on={toL(x)} /> }] : []),
    { key: 'last', label: 'Last Watched', width: '140px', hidePhone: true, value: (x) => x.rec.lastAt, cell: (x) => <LastStamp v={stampOr(x.rec.lastAt)} /> },
    { key: 'st', label: 'Status', width: '104px', value: (x) => x.rec.pct, cell: (x) => <Pill tone={statusTone(x.rec.status)}>{x.rec.status}</Pill> },
  ];
  const desc = `${videoWhere(v)}${v.durationS ? ` · ${clockOf(v.durationS)}` : ''}`;
  return (
    <Drawer title={v.title} description={desc} width={880} onClose={close}>
      {backBtn}
      <Seg
        label="Status"
        value={st}
        onChange={setSt}
        options={[
          ['All', 'All'],
          ['Started', 'Started'],
          ['Finished', 'Finished'],
          ['Not Started', 'Not Started'],
        ]}
      />
      {rows.length ? (
        <Table label={v.title} cols={cols} rows={rows} rowKey={(x) => x.learner.id} onRow={(x) => toL(x)()} empty={{ icon: 'r2Search', title: C.drawer.noOne }} />
      ) : (
        <InsEmpty icon="r2Search" title={st !== 'All' ? C.noMatch : C.drawer.noOne} clear={st !== 'All' ? () => setSt('All') : undefined} />
      )}
    </Drawer>
  );
}

type ThingFilter = 'All' | 'Clicked' | 'Never';

/** D-280, spec § 12.6: a thing's learners, with Clicked or Never, the most recently active first. */
function ThingDrawer({ m, id, st0, backBtn, push, close }: { m: InsightsModel; id: string; st0: ThingFilter; backBtn: ReactNode; push: (d: DrawerItem) => void; close: () => void }) {
  const [st, setSt] = useState<ThingFilter>(st0);
  const vm = clickDrawer(m, id, st);
  if (!vm) return null;
  type Row = (typeof vm.rows)[number];
  const toL = (x: Row) => () => push({ k: 'learner', id: x.learner.id });
  const cols: Column<Row>[] = [
    { key: 'n', label: 'Learner', width: 'minmax(170px,1.6fr)', value: (x) => x.learner.name, cell: (x) => <LearnerTwo l={x.learner} /> },
    { key: 'last', label: 'Last Active', width: '150px', value: (x) => x.learner.lastActive, cell: (x) => <LastStamp v={stampOr(x.learner.lastActive)} /> },
    { key: 'st', label: 'Status', width: '96px', value: (x) => (x.clicked ? 1 : 0), cell: (x) => (x.clicked ? <Pill tone="ok">Clicked</Pill> : <Pill tone="neutral">Never</Pill>) },
  ];
  return (
    <Drawer title={vm.thing.label} description={`${vm.thing.where} · ${vm.thing.kind}`} width={720} onClose={close}>
      {backBtn}
      <Seg
        label="Status"
        value={st}
        onChange={setSt}
        options={[
          ['All', 'All'],
          ['Clicked', 'Clicked'],
          ['Never', 'Never'],
        ]}
      />
      {vm.rows.length ? (
        <Table label={vm.thing.label} cols={cols} rows={vm.rows} rowKey={(x) => x.learner.id} onRow={(x) => toL(x)()} empty={{ icon: 'r2Search', title: C.drawer.noOne }} />
      ) : (
        <InsEmpty icon="r2Search" title={st !== 'All' ? C.noMatch : C.drawer.noOne} clear={st !== 'All' ? () => setSt('All') : undefined} />
      )}
    </Drawer>
  );
}

/** A learner's facts, the step the drawer was opened at, and their videos. */
function LearnerBody({ m, l, at, phone }: { m: InsightsModel; l: InsLearner; at?: string; phone: boolean }) {
  const f = learnerFacts(m, l);
  const step = at ? (m.weeks.flatMap((w) => w.steps).find((x) => x.key === at) ?? null) : null;
  const state = step ? m.state(l.id, step.key) : null;
  const vids = learnerVideos(m, l.id);
  const cols: Column<(typeof vids)[number]>[] = [
    { key: 'v', label: 'Video', width: 'minmax(180px,2fr)', value: (x) => x.v.title, cell: (x) => <Two a={x.v.title} b={stepLabel(x.v)} /> },
    {
      key: 'w',
      label: 'Watched',
      width: '128px',
      value: (x) => x.r.pct,
      cell: (x) => (
        <span className={s.pbar}>
          <Bar pct={x.r.pct} />
          <span className={k.tn}>{x.r.pct}%</span>
        </span>
      ),
    },
    { key: 'st', label: 'Status', width: '104px', value: (x) => x.r.pct, cell: (x) => <Pill tone={statusTone(x.r.status)}>{x.r.status}</Pill> },
  ];
  const shown = step ? vids.filter((x) => x.v.stepKey === step.key) : vids;
  return (
    <>
      <span className={k.me}>
        {C.drawer.lastActive} <Stamp v={stampOr(l.lastActive)} />
        {l.test ? ` · ${C.drawer.testNote}` : ''}
      </span>
      <LinkFacts
        items={[
          { label: 'Videos Finished', value: `${f.videosFinished} of ${f.videosTotal}` },
          { label: 'Steps Done', value: `${f.stepsDone} of ${f.stepsTotal}` },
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
            </b>
          </span>
        </div>
      ) : null}
      {shown.length ? <Table label={`${l.name}'s videos`} cols={phone ? cols.filter((c) => c.key !== 'w') : cols} rows={shown} rowKey={(x) => x.v.key} empty={{ icon: 'r2Play', title: C.videos.noPlays }} /> : null}
    </>
  );
}
