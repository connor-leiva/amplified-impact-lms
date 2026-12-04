// D-282 (Learner Insights, PR 5; spec § 12.4): Cohort › Insights › Time's view-models. Pure, like the rest of
// `cohort-insights.ts`, but apart from the barrel (`@ai/core/cohort-insights-time`, as `cohort-learner` is): only the
// admin screen reads it, so it stays out of the core chunk every learner page loads (spec § 10's weight budget).

import { dayList, programDay } from './console-usage';
import { insightsMedian as median } from './cohort-insights';
import type { InsLearner, InsStep, InsightsModel, InsightsTimeRow } from './cohort-insights';
import { SURFACE_LABEL, SURFACE_LABELS } from './learner-events';
import type { SurfaceLabel } from './learner-events';

const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

export interface TimeFilters {
  week: number | null;
  surface: SurfaceLabel | null;
}
export const NO_TIME_FILTERS: TimeFilters = { week: null, surface: null };

export interface TimeStepRowVM {
  step: InsStep;
  /** Learners with any time on it, and the median, total and longest of their minutes. */
  n: number;
  med: number;
  tot: number;
  max: number;
  /** Learners who never opened it (Not Started). */
  never: number;
}

export interface TimeSurfaceRowVM {
  surface: SurfaceLabel;
  n: number;
  med: number;
  tot: number;
  /** Of the total, minutes with a video playing. */
  watch: number;
}

export interface TimeVM {
  /** The bars' program days, from the later of the range's start and the day tracking started. */
  days: { day: string; min: number }[];
  /** The day tracking started, when the range starts before it ("Days before … were not tracked."). */
  untrackedBefore: string | null;
  steps: TimeStepRowVM[];
  surfaces: TimeSurfaceRowVM[];
  /** No active time at all, for anyone, ever. */
  none: boolean;
  /** No active time in the range with these filters. */
  empty: boolean;
}

const weekOfModule = (m: InsightsModel): Map<string, number> => new Map(m.weeks.map((w) => [w.moduleId, w.n]));

/** The time rows in the model's range, the week and the surface. */
function timeRows(m: InsightsModel, week: number | null, surface: SurfaceLabel | null): InsightsTimeRow[] {
  const wk = weekOfModule(m);
  return m.time.filter((r) => r.day >= m.from && r.day <= m.to && (week === null || wk.get(r.moduleId) === week) && (!surface || SURFACE_LABEL[r.surface] === surface));
}

/** Minutes per learner, of those with any. */
function perLearner(rows: readonly InsightsTimeRow[]): number[] {
  const by = new Map<string, number>();
  for (const r of rows) by.set(r.userId, (by.get(r.userId) ?? 0) + r.seconds / 60);
  return [...by.values()];
}

export function timeVM(m: InsightsModel, f: TimeFilters): TimeVM {
  const R = timeRows(m, f.week, f.surface);
  const startDay = m.trackingStartedAt ? programDay(m.trackingStartedAt) : null;
  const first = startDay && startDay > m.from ? startDay : m.from;
  const days = (first <= m.to ? dayList(first, m.to) : []).map((day) => ({ day, min: sum(R.filter((r) => r.day === day).map((r) => r.seconds)) / 60 }));
  const steps =
    !f.surface || f.surface === 'Step'
      ? m.weeks
          .filter((w) => w.open && (f.week === null || w.n === f.week))
          .flatMap((w) => w.steps)
          .map((step): TimeStepRowVM => {
            const per = perLearner(R.filter((r) => r.surface === 'step' && `${r.moduleId}:${r.stepId}` === step.key));
            return { step, n: per.length, med: median(per), tot: sum(per), max: Math.max(0, ...per), never: m.learners.filter((l) => m.state(l.id, step.key) === 'none').length };
          })
          .sort((a, b) => b.tot - a.tot || a.step.w - b.step.w || a.step.s - b.step.s)
      : [];
  const surfaces = SURFACE_LABELS.filter((x) => !f.surface || x === f.surface)
    .map((surface): TimeSurfaceRowVM => {
      const zs = R.filter((r) => SURFACE_LABEL[r.surface] === surface);
      const per = perLearner(zs);
      return { surface, n: per.length, med: median(per), tot: sum(per), watch: sum(zs.map((r) => r.watching)) / 60 };
    })
    .sort((a, b) => b.tot - a.tot);
  return { days, untrackedBefore: startDay && startDay > m.from ? startDay : null, steps, surfaces, none: !m.time.length, empty: !R.length };
}

/** What a time figure's drawer lists: a day's bar, a step's figures or a surface's. */
export type TimeDrawerOf = { what: 'day'; day: string; week: number | null; surface: SurfaceLabel | null } | { what: 'step'; step: string; week: number | null } | { what: 'surface'; surface: SurfaceLabel; week: number | null };

export interface TimeDrawerRowVM {
  learner: InsLearner;
  min: number;
  watch: number;
}

/** The learners behind a time figure, most minutes first. */
export function timeDrawerVM(m: InsightsModel, d: TimeDrawerOf): TimeDrawerRowVM[] {
  const R =
    d.what === 'day'
      ? timeRows({ ...m, from: d.day, to: d.day }, d.week, d.surface)
      : d.what === 'step'
        ? timeRows(m, d.week, 'Step').filter((r) => r.surface === 'step' && `${r.moduleId}:${r.stepId}` === d.step)
        : timeRows(m, d.week, d.surface);
  return m.learners
    .map((learner) => {
      const zs = R.filter((r) => r.userId === learner.id);
      return { learner, min: sum(zs.map((r) => r.seconds)) / 60, watch: sum(zs.map((r) => r.watching)) / 60 };
    })
    .filter((x) => x.min > 0)
    .sort((a, b) => b.min - a.min || a.learner.name.localeCompare(b.learner.name));
}
