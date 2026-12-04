import { describe, expect, it } from 'vitest';
import { NO_CLICKS_FILTERS, clicksVM, insightsModel, insightsTiles, stepsVM, videosVM, NO_STEPS_FILTERS, NO_VIDEO_FILTERS } from '@ai/core/cohort-insights';
import { NO_TIME_FILTERS, timeVM } from '@ai/core/cohort-insights-time';
import { parityDb } from '../../../../data/parity-r2-db';
import { BEFORE_TRACKING, INS_COPY, fixtureInsights, readAddress, whenOr, writeAddress } from './insights.vm';

// D-278: Cohort › Insights' address, words and fixture, and the mockup's figures on the mockup's own made-up roster.

const NOW = Date.parse('2026-12-10T16:30:00Z');

describe('Cohort › Insights view model (D-278)', () => {
  it('reads and writes its address, defaults left out', () => {
    expect(readAddress(new URLSearchParams(''))).toEqual({ view: 'videos', range: '7d', by: 'video', rows: 'learners' });
    expect(readAddress(new URLSearchParams('view=nope&range=year'))).toMatchObject({ view: 'videos', range: '7d' });
    const a = readAddress(new URLSearchParams('view=steps&rows=teams&range=cohort'));
    expect(a).toEqual({ view: 'steps', range: 'cohort', by: 'video', rows: 'teams' });
    expect(writeAddress(a)).toEqual({ view: 'steps', range: 'cohort', rows: 'teams' });
    expect(writeAddress({ ...a, view: 'videos', by: 'learner', range: '7d' })).toEqual({ by: 'learner' });
  });

  it('says "tracking starts" where no date exists yet, and the MT / CT stamp once one does', () => {
    expect(whenOr(null)).toBe(BEFORE_TRACKING);
    expect(INS_COPY.time.empty(whenOr(null))).toBe('Time starts showing once learners use the LMS after tracking starts.');
    expect(whenOr(Date.parse('2026-12-01T16:00:00Z'))).toBe('Dec 1, 9:00 AM MT / 10:00 AM CT');
  });

  it('draws the mockup’s figures on its made-up roster (the parity fixture)', () => {
    const db = parityDb('/admin/cohort/dec26/insights');
    const data = fixtureInsights(db, 'dec26', NOW);
    const m = insightsModel({ db, cohortId: 'dec26', now: NOW, range: '7d', showTest: false, data });
    expect(m.learners).toHaveLength(9);
    expect(m.learners.every((l) => l.name.endsWith('(made up)'))).toBe(true);
    const t = insightsTiles(m);
    expect([t.active, t.n, t.videoAvg, t.quiet]).toEqual([6, 9, 42, 3]);
    expect(stepsVM(m, { ...NO_STEPS_FILTERS, mode: 'learners' }).columns.slice(0, 8).map((c) => c.pctDone)).toEqual([89, 78, 67, 67, 67, 56, 44, 33]);
    expect(videosVM(m, NO_VIDEO_FILTERS).byVideo[0]).toMatchObject({ video: { title: 'Reading the Rubric' }, started: 4, finished: 2, n: 9, notStarted: 5 });
    // The test learner is left out unless the switch is on.
    const withTest = insightsModel({ db, cohortId: 'dec26', now: NOW, range: '7d', showTest: true, data });
    expect(withTest.learners.map((l) => l.name)).toContain('Accelerator Test');
  });

  it('makes up fixture usage with no lesson plays, as usage_daily holds none before PR 2', () => {
    const db = parityDb('/admin/cohort/dec26/insights');
    const d = fixtureInsights(db, 'dec26', NOW);
    // D-280: the fixture's click log starts a week before now.
    expect(d.summary).toEqual({ cohortId: 'dec26', trackingStartedAt: NOW - 7 * 86_400_000, lessonPlaysSince: null });
    expect(d.usage.rows.length).toBeGreaterThan(0);
    expect(d.usage.rows.every((r) => r.lessonPlays === 0)).toBe(true);
  });

  it('makes up fixture clicks that the Never Clicked rows count, the same every run (D-280)', () => {
    const db = parityDb('/admin/cohort/dec26/insights');
    const d = fixtureInsights(db, 'dec26', NOW);
    expect(d.clicks!.rows.length).toBeGreaterThan(0);
    expect(fixtureInsights(db, 'dec26', NOW).clicks).toEqual(d.clicks);
    const m = insightsModel({ db, cohortId: 'dec26', now: NOW, range: '7d', showTest: false, data: d });
    const vm = clicksVM(m, NO_CLICKS_FILTERS);
    expect(vm.any).toBe(true);
    expect(vm.rows.some((r) => r.clickedBy.length > 0)).toBe(true);
    expect(vm.rows.every((r) => r.clickedBy.length + r.never.length === r.n)).toBe(true);
  });

  it('makes up fixture time that fills the Time view and never changes the heatmap’s states (D-282)', () => {
    const db = parityDb('/admin/cohort/dec26/insights');
    const d = fixtureInsights(db, 'dec26', NOW);
    expect(fixtureInsights(db, 'dec26', NOW).time).toEqual(d.time);
    const m = insightsModel({ db, cohortId: 'dec26', now: NOW, range: '7d', showTest: false, data: d });
    const vm = timeVM(m, NO_TIME_FILTERS);
    expect(vm.none).toBe(false);
    expect(vm.steps.some((r) => r.tot > 0)).toBe(true);
    expect(vm.surfaces.find((r) => r.surface === 'Replay')!.watch).toBeGreaterThan(0);
    expect(insightsTiles(m).timeMedian).toBeGreaterThan(0);
    const without = insightsModel({ db, cohortId: 'dec26', now: NOW, range: '7d', showTest: false, data: { ...d, time: undefined } });
    for (const l of m.learners) for (const st of m.openSteps) expect(m.state(l.id, st.key)).toBe(without.state(l.id, st.key));
  });
});
