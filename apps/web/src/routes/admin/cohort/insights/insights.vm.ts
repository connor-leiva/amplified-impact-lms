// D-278 (Learner Insights, PR 1): Cohort › Insights' words, its address and the fixture's rows. The views' numbers are
// `@ai/core/cohort-insights`'s; this file holds only what the screen reads beside them.
//
// Every string here is the mockup's (handoff/admin-mockup/insights-screens.jsx) or SPEC-learner-insights.md § 12's. Where
// a string names the day tracking started and none has (no event log before PR 2), it says "tracking starts" in the
// date's place (D-278, open question 1).

import { BUCKET_MS, addDays, adminStamp, dayLabel, dayList, programDay, programDayStart } from '@ai/core';
import { rangeDays } from '@ai/core/cohort-insights';
import type { TimelineSources } from '@ai/core/cohort-insights-timeline';
import type { Db, LearnerSurface } from '@ai/core';
import type { InsightsTimeRow, InsightsWatchRow, InsightsClickRow, InsightsData, InsightsRange, InsightsUsageRow, InsightsView, StepState } from '@ai/core/cohort-insights';
import { fixtureOpened } from '../../../../data/fixture-opened';
import { INSIGHT_TARGETS } from '@ai/core';
import { INSIGHTS_RANGES, INSIGHTS_VIEWS, insightsLearners, insightsModel, isInsightsRange, isInsightsView } from '@ai/core/cohort-insights';

export const INS_COPY = {
  trackingStarted: 'Tracking started:',
  notStarted: 'Not started yet',
  range: 'Range',
  showTest: 'Show Test Accounts',
  views: 'Insights',
  tiles: {
    active: { label: 'Active This Week', sub: 'Any time or event in the last 7 days' },
    video: { label: 'Video Watched', sub: 'Average of each learner\'s videos' },
    time: { label: 'Time Per Learner', sub: (range: string) => `Median active time, ${range}` },
    quiet: { label: 'Quiet Learners', sub: 'No activity in 7 days' },
  },
  noMatch: 'Nothing matches these filters.',
  clear: 'Clear Filters',
  videos: {
    modes: [
      ['video', 'By Video'],
      ['learner', 'By Learner'],
    ] as const,
    allWeeks: 'All Weeks',
    allPaths: 'All Paths',
    allStatuses: 'All Statuses',
    find: 'Find a learner or team',
    noneOpen: 'No videos are open yet. They show here when week 1 opens.',
    noPlays: 'No one has pressed play yet.',
    note: (when: string) => `Watched is the share of the video played, added up across visits. Before ${when}, only the longest single visit is known.`,
  },
  steps: {
    modes: [
      ['learners', 'Learners'],
      ['teams', 'Teams'],
    ] as const,
    allStates: 'All States',
    find: 'Find a team',
    noneOpen: 'No steps are open yet.',
    noLearners: 'No learners in this cohort yet.',
    note: 'Done: the step is verified or every check is done. Partial: some checks, a video started, or time on the step. Opened: viewed only. A cell opens that learner\'s activity at that step; % Done opens who has not finished it.',
  },
  time: {
    empty: (when: string) => `Time starts showing once learners use the LMS after ${when}.`,
    noneInRange: 'No active time in this range.',
    note: 'Time counts only while the page is open, in focus and in use. Idle time after 90 seconds is not counted.',
    allSurfaces: 'All Surfaces',
    chart: 'Active Minutes By Day',
    chartSub: (before: string | null) => `Program days, Central time${before ? `. Days before ${dayLabel(before)} were not tracked.` : ''}`,
    activeMinutes: 'Active Minutes',
    perStep: 'Time Per Step',
    bySurface: 'By Surface',
    watching: 'of which watching',
    dayDesc: 'Active minutes, a program day in Central time',
  },
  people: {
    find: 'Find a learner',
    allTeams: 'All Teams',
    quiet: 'Quiet',
    attention: 'Needs Attention',
    empty: 'No learners in this cohort yet.',
    note: (when: string) => `Quiet: no activity in 7 days. Needs Attention: watched under 25 percent of the open weeks' videos, on average. Time Total counts from ${when}.`,
  },
  clicks: {
    allKinds: 'All Kinds',
    empty: (when: string) => `Clicks show here once learners use the course after ${when}.`,
    note: (when: string) => `Counts start ${when}. Downloads and join clicks are counted on the server, the rest in the browser. Only things in open weeks are listed.`,
  },
  usage: {
    chart: 'Sign-Ins And Lesson Plays By Day',
    chartSub: 'Program days, Central time',
    signIns: 'Sign-Ins',
    lessonPlays: 'Lesson Plays',
    empty: 'No usage in this range.',
    note: (when: string) => `Lesson Plays are counted from ${when}. Sign-ins, joins and skill guide opens are counted for the whole cohort.`,
    dayDesc: 'Sign-ins and lesson plays, a program day in Central time',
  },
  drawer: {
    lastActive: 'Last Active',
    testNote: 'Test account, hidden unless Show Test Accounts is on',
    openPerson: 'Open Person',
    noOne: 'No one yet.',
  },
  /** D-283: a learner's timeline (spec § 12.7). */
  timeline: {
    kind: 'Kind',
    empty: 'No activity yet. Nothing has been recorded for this person.',
    older: 'Load Older',
    marked: 'Its items are marked below.',
    nothingAt: 'Nothing is recorded on this step yet.',
    predates: (when: string) => `Activity before ${when} is not recorded. Progress and turn-ins still show.`,
  },
} as const;

/** The words in a date's place before tracking has started. */
export const BEFORE_TRACKING = 'tracking starts';

/** "Dec 1, 9:00 AM MT / 10:00 AM CT", or "tracking starts" when there is no date yet. */
export const whenOr = (t: number | null): string => (t ? adminStamp(t) : BEFORE_TRACKING);

export const STATE_CLASS: Readonly<Record<StepState, string>> = { done: 'done', partial: 'part', opened: 'open', none: 'none', locked: 'lock' };

// ---- the address -------------------------------------------------------------------------------------------------------

export interface InsightsAddress {
  view: InsightsView;
  range: InsightsRange;
  /** Videos' By Video or By Learner, `?by=learner`. */
  by: 'video' | 'learner';
  /** Steps' rows, `?rows=teams`. */
  rows: 'learners' | 'teams';
}

export function readAddress(q: URLSearchParams): InsightsAddress {
  const view = q.get('view');
  const range = q.get('range');
  return {
    view: isInsightsView(view) ? view : 'videos',
    range: isInsightsRange(range) ? range : '7d',
    by: q.get('by') === 'learner' ? 'learner' : 'video',
    rows: q.get('rows') === 'teams' ? 'teams' : 'learners',
  };
}

/** The address's query, defaults left out. */
export function writeAddress(a: InsightsAddress): Record<string, string> {
  const out: Record<string, string> = {};
  if (a.view !== 'videos') out.view = a.view;
  if (a.range !== '7d') out.range = a.range;
  if (a.view === 'videos' && a.by === 'learner') out.by = 'learner';
  if (a.view === 'steps' && a.rows === 'teams') out.rows = 'teams';
  return out;
}

export const VIEW_TABS = INSIGHTS_VIEWS.map(([id, label]) => ({ id, label }));
export const RANGE_OPTS = INSIGHTS_RANGES;

// ---- the fixture -------------------------------------------------------------------------------------------------------

const hash = (a: string, b: number): number => {
  let h = 2166136261 ^ b;
  for (let i = 0; i < a.length; i++) h = Math.imul(h ^ a.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
};

/**
 * The fixture's usage (no server): each of the cohort's learners signs in on their last sign-in's day and on some days
 * before it, and opens a skill guide now and then. Lesson plays are zero, as `usage_daily` holds none before PR 2.
 * Made up from the snapshot's own learners; nothing here names a person.
 */
export function fixtureInsights(db: Db, cohortId: string, now: number): InsightsData {
  const co = db.cohorts.find((c) => c.id === cohortId) ?? null;
  const span = rangeDays('cohort', now, co ? co.start : null);
  const from = span.from < addDays(span.to, -29) ? addDays(span.to, -29) : span.from;
  const rows: InsightsUsageRow[] = [];
  for (const u of insightsLearners(db, cohortId, true)) {
    if (!u.last) continue;
    const last = programDay(u.last);
    for (const day of dayList(from, span.to)) {
      if (day > last) break;
      const on = day === last || hash(u.id, Number(day.slice(8))) < 0.45;
      if (!on) continue;
      const h = hash(u.id, Number(day.slice(8)) + 40);
      rows.push({ userId: u.id, day, signIns: 1 + (h > 0.8 ? 1 : 0), joins: 0, guideOpens: h > 0.5 ? Math.round(h * 3) : 0, lessonPlays: 0 });
    }
  }
  // D-280: clicks for the fixture, the same every run: each learner who has signed in clicks some of the things worth
  // clicking, on their last day. Tracking starts a week before now.
  const started = now - 7 * 86_400_000;
  const base = insightsModel({ db, cohortId, now, range: 'cohort', showTest: true, data: null });
  const things = base.things;
  // D-281: the merged watch rows, from each learner's saved progress: one to three visits each, the same every run.
  const watch: InsightsWatchRow[] = [];
  for (const u of insightsLearners(db, cohortId, true))
    for (const vp of u.videoProgress ?? []) {
      const v = base.videos.find((x) => x.moduleId === vp.moduleId && x.videoId === vp.videoId);
      if (!v?.durationS || vp.maxPct <= 0) continue;
      const visits = 1 + Math.floor(hash(u.id, vp.videoId.length + 110) * 3);
      watch.push({ userId: u.id, moduleId: vp.moduleId, videoId: vp.videoId, watchedS: Math.round(vp.maxPct * v.durationS), durationS: v.durationS, visits, lastAt: vp.updatedAt, completedAt: null });
    }
  const clicks: InsightsClickRow[] = [];
  for (const u of insightsLearners(db, cohortId, true)) {
    if (!u.last || u.last < started) continue;
    things.forEach((t, j) => {
      if (hash(u.id, j + 70) > 0.55) return;
      const [reg, key = ''] = t.id.split(':');
      const def = INSIGHT_TARGETS.find((x) => x.id === reg)!;
      const byModule = def.each === 'transcript' || def.each === 'files';
      const at = Math.max(started, u.last! - Math.round(hash(u.id, j + 90) * 3_600_000));
      clicks.push({ userId: u.id, name: def.events[def.each === 'kit' ? 1 : 0]!, moduleId: byModule ? key : null, target: byModule || def.each === 'once' ? null : key, first: at, last: at });
    });
  }
  // D-282: active time for the fixture, the same every run: each learner active since tracking started spends some
  // minutes on a few open steps, the week page and the schedule on some days, with some of the step time watching. Step
  // time goes only on steps already Done or Partial, so the heatmap draws the mockup's states (time is Partial, D-282).
  const time: InsightsTimeRow[] = [];
  const OTHER: readonly [LearnerSurface, number][] = [
    ['week', 12],
    ['schedule', 4],
    ['vault', 3],
    ['replay', 20],
    ['skills', 6],
  ];
  for (const u of insightsLearners(db, cohortId, true)) {
    if (!u.last || u.last < started) continue;
    const steps = base.openSteps.filter((x) => base.state(u.id, x.key) === 'done' || base.state(u.id, x.key) === 'partial');
    for (const day of dayList(programDay(started), programDay(u.last))) {
      const d = Number(day.slice(8));
      if (day !== programDay(u.last) && hash(u.id, d + 130) > 0.5) continue;
      const last = Math.min(u.last, now);
      for (let j = 0; steps.length && j < 1 + Math.floor(hash(u.id, d + 140) * 3); j++) {
        const st = steps[Math.floor(hash(u.id, d * 7 + j + 150) * steps.length)]!;
        const seconds = 60 * (4 + Math.round(hash(u.id, d * 7 + j + 160) * 36));
        time.push({ userId: u.id, day, moduleId: st.moduleId, stepId: st.stepId, surface: 'step', seconds, watching: Math.round(seconds * hash(u.id, d + j + 170) * 0.6), last });
      }
      OTHER.forEach(([surface, max], j) => {
        const h = hash(u.id, d * 11 + j + 180);
        if (h > 0.55) return;
        const seconds = 60 * (1 + Math.round(h * max));
        time.push({ userId: u.id, day, moduleId: '', stepId: '', surface, seconds, watching: surface === 'replay' ? Math.round(seconds * 0.8) : 0, last });
      });
    }
  }
  // One row per learner, day and key, as the API sums them.
  const byKey = new Map<string, InsightsTimeRow>();
  for (const r of time) {
    const k = `${r.userId}\n${r.day}\n${r.moduleId}\n${r.stepId}\n${r.surface}`;
    const prev = byKey.get(k);
    byKey.set(k, prev ? { ...prev, seconds: prev.seconds + r.seconds, watching: prev.watching + r.watching } : r);
  }
  return {
    summary: { cohortId, trackingStartedAt: started, lessonPlaysSince: null },
    usage: { cohortId, from, to: span.to, rows },
    clicks: { cohortId, rows: clicks, opened: [...fixtureOpened()] },
    videos: { cohortId, rows: watch },
    time: { cohortId, rows: [...byKey.values()] },
  };
}

/**
 * D-283: a learner's timeline sources in the fixture build, from the same made-up rows Insights shows: their clicks,
 * watching, checks and sign-ins, and each day's active time laid out from 9 AM CT (a page view as each step's time
 * starts). The same every run. In http mode the API reads the real tables.
 */
export function fixtureTimeline(db: Db, cohortId: string, now: number, userId: string): TimelineSources {
  const data = fixtureInsights(db, cohortId, now);
  const u = db.users.find((x) => x.id === userId) ?? null;
  const events: TimelineSources['events'] = (data.clicks?.rows ?? [])
    .filter((c) => c.userId === userId)
    .map((c) => ({ at: c.first, name: c.name, moduleId: c.moduleId, stepId: null, target: c.target, data: c.name === 'path_switch' ? { to: u && u.coursePrefs?.find((p) => p.key === 'path')?.value === 'chatgpt' ? 'chatgpt' : 'claude' } : null }));
  const time: TimelineSources['time'] = [];
  const rows = (data.time?.rows ?? []).filter((r) => r.userId === userId);
  rows.forEach((r, j) => {
    const at = Math.min(now, programDayStart(r.day) + 9 * 3_600_000 + j * 7 * 60_000);
    const bucket = at - (at % BUCKET_MS);
    time.push({ bucket, moduleId: r.moduleId, stepId: r.stepId, surface: r.surface, seconds: r.seconds });
    if (r.surface === 'step') events.push({ at: bucket, name: 'page_view', moduleId: r.moduleId, stepId: r.stepId, target: null, data: null });
  });
  return {
    events,
    time,
    watch: (data.videos?.rows ?? []).filter((w) => w.userId === userId),
    checks: (u?.checks ?? []).filter((c) => c.checked && c.checkedAt).map((c) => ({ at: c.checkedAt!, moduleId: c.moduleId, stepId: c.stepId, itemId: c.itemId })),
    turnIns: [],
    signIns: data.usage.rows.filter((r) => r.userId === userId && r.signIns > 0).map((r) => ({ day: r.day, count: r.signIns })),
    lastSignIn: u?.last ?? null,
  };
}
