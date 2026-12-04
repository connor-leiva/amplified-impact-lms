// D-278 (Learner Insights, PR 1): Cohort › Insights' words, its address and the fixture's rows. The views' numbers are
// `@ai/core/cohort-insights`'s; this file holds only what the screen reads beside them.
//
// Every string here is the mockup's (handoff/admin-mockup/insights-screens.jsx) or SPEC-learner-insights.md § 12's. Where
// a string names the day tracking started and none has (no event log before PR 2), it says "tracking starts" in the
// date's place (D-278, open question 1).

import { addDays, adminStamp, dayList, programDay, rangeDays } from '@ai/core';
import type { Db, InsightsWatchRow, InsightsClickRow, InsightsData, InsightsRange, InsightsUsageRow, InsightsView, StepState } from '@ai/core';
import { fixtureOpened } from '../../../../data/fixture-opened';
import { INSIGHTS_RANGES, INSIGHTS_VIEWS, INSIGHT_TARGETS, insightsLearners, insightsModel, isInsightsRange, isInsightsView } from '@ai/core';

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
    note: 'Time counts only while the page is open, in focus and in use. Idle time after 90 seconds is not counted.',
  },
  people: {
    find: 'Find a learner',
    allTeams: 'All Teams',
    quiet: 'Quiet',
    attention: 'Needs Attention',
    empty: 'No learners in this cohort yet.',
    note: 'Quiet: no activity in 7 days. Needs Attention: watched under 25 percent of the open weeks\' videos, on average.',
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
  return {
    summary: { cohortId, trackingStartedAt: started, lessonPlaysSince: null },
    usage: { cohortId, from, to: span.to, rows },
    clicks: { cohortId, rows: clicks, opened: [...fixtureOpened()] },
    videos: { cohortId, rows: watch },
  };
}
