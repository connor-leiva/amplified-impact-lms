// D-283 (SPEC-learner-insights.md § 12.7): one learner's timeline. The API's merge (`timelineRows`) and the screen's
// words, chips, weeks and days (`timelineVM`), over a small hand-made cohort.
import { describe, expect, it } from 'vitest';
import { blankModule, seed } from '../src';
import { insightsModel } from '../src/cohort-insights';
import type { AIEmployee, Db, Learner, Step } from '../src';
import { acceleratorModuleId } from '../src/accelerator';
import { NO_TIMELINE_FILTERS, TIMELINE_PAGE, timeRuns, timelineRows, timelineVM } from '../src/cohort-insights-timeline';
import type { TimelineSources } from '../src/cohort-insights-timeline';

const T = (s: string): number => Date.parse(`${s}-07:00`);
const NOW = T('2026-12-08T16:00:00');
const MIN = 60_000;
const W0 = acceleratorModuleId(0);

const step = (id: string, text: string, blocks: unknown[]): Step =>
  ({ id, text, ch: '', mins: 10, t: 0, hint: '', paths: { claude: { blocks }, chatgpt: { blocks } } }) as unknown as Step;

function db(): Db {
  const d = seed('live');
  const m: AIEmployee = {
    ...blankModule(0, NOW),
    id: W0,
    name: 'Week 0',
    kind: 'week',
    status: 'published',
    opens: null,
    checklist: [
      step('s1', 'Orientation', [{ type: 'video', id: 'v1', title: 'How a Week Runs', durationS: 600, source: { upload: 'u/v1.mp4' } }, { type: 'check', id: 'c1', title: 'Watch the orientation' }]),
      step('s2', 'Report', [{ type: 'check', id: 'c2', title: 'Turn in your report', action: { type: 'upload', kind: 'live_read' } }]),
    ],
    course: { week: 0, title: 'Foundations', media: [] } as unknown as AIEmployee['course'],
  };
  d.modules = [m];
  d.teams = [{ id: 't1', name: 'Northline Realty', ownerId: 'u_a', seats: 5 }];
  const u = { id: 'u_a', name: 'Alex Morgan', email: 'a@example.test', tier: 'team', role: 'Agent', teamId: 't1', cohortId: 'dec26', joined: T('2026-11-20T09:00:00'), last: null, status: 'active', progress: {} } as unknown as Learner;
  d.users = [u];
  delete d.roster;
  return d;
}

const empty = (): TimelineSources => ({ events: [], time: [], watch: [], checks: [], turnIns: [], signIns: [], lastSignIn: null });
const model = (d: Db) => insightsModel({ db: d, cohortId: 'dec26', now: NOW, range: '7d', showTest: false, data: null });

describe('the merge (timelineRows)', () => {
  it('puts every source in one list, newest first', () => {
    const src: TimelineSources = {
      ...empty(),
      events: [
        { at: T('2026-12-02T09:00:00'), name: 'page_view', moduleId: W0, stepId: 's1', target: null, data: null },
        { at: T('2026-12-02T09:20:00'), name: 'video_complete', moduleId: W0, stepId: 's1', target: 'v1', data: null },
        { at: T('2026-12-03T10:00:00'), name: 'path_switch', moduleId: null, stepId: null, target: null, data: { from: 'claude', to: 'chatgpt' } },
      ],
      watch: [{ moduleId: W0, videoId: 'v1', watchedS: 372, durationS: 600, visits: 2, lastAt: T('2026-12-02T09:19:00'), completedAt: null }],
      checks: [{ at: T('2026-12-02T09:25:00'), moduleId: W0, stepId: 's1', itemId: 'c1' }],
      turnIns: [{ at: T('2026-12-04T11:00:00'), moduleId: W0, kind: 'live_read' }],
    };
    const t = timelineRows('u_a', src);
    expect(t.rows.map((r) => r.kind)).toEqual(['turn', 'click', 'check', 'finish', 'watch', 'open']);
    expect(t.next).toBeNull();
    expect(t.rows.find((r) => r.kind === 'watch')!.data).toEqual({ visits: 2, pct: 62 });
  });

  it('keeps one page view a day a step: the day’s first', () => {
    const pv = (at: number, s = 's1') => ({ at, name: 'page_view' as const, moduleId: W0, stepId: s, target: null, data: null });
    const t = timelineRows('u_a', { ...empty(), events: [pv(T('2026-12-02T15:00:00')), pv(T('2026-12-02T09:00:00')), pv(T('2026-12-02T10:00:00'), 's2'), pv(T('2026-12-03T09:00:00'))] });
    expect(t.rows.map((r) => [r.stepId, r.at])).toEqual([
      ['s1', T('2026-12-03T09:00:00')],
      ['s2', T('2026-12-02T10:00:00')],
      ['s1', T('2026-12-02T09:00:00')],
    ]);
  });

  it('splits active time into visits at the 30-minute gap, one run per place a visit', () => {
    const b = (at: string, seconds: number, stepId = 's1') => ({ bucket: T(at), moduleId: W0, stepId, surface: 'step' as const, seconds });
    const runs = timeRuns([b('2026-12-02T09:00:00', 300), b('2026-12-02T09:05:00', 240), b('2026-12-02T09:10:00', 60, 's2'), b('2026-12-02T09:46:00', 120), b('2026-12-02T12:00:00', 10)]);
    // 09:00 to 09:15 is one visit; 09:46 begins another (over 30 minutes after 09:15 ends); 12:00's 10 seconds read 0 Min.
    expect(runs.map((r) => [r.stepId, r.n, r.at])).toEqual([
      ['s1', 540, T('2026-12-02T09:10:00')],
      ['s2', 60, T('2026-12-02T09:15:00')],
      ['s1', 120, T('2026-12-02T09:51:00')],
    ]);
  });

  it('gives sign-ins their time on the last day and only the day before it', () => {
    const t = timelineRows('u_a', { ...empty(), signIns: [{ day: '2026-12-02', count: 2 }, { day: '2026-12-05', count: 1 }, { day: '2026-12-06', count: 0 }], lastSignIn: T('2026-12-05T08:30:00') });
    expect(t.rows).toMatchObject([
      { kind: 'sign', at: T('2026-12-05T08:30:00'), n: 1 },
      { kind: 'sign', n: 2, dayOnly: true },
    ]);
  });

  it('pages by 100, with the cursor at the last row shown', () => {
    const events = Array.from({ length: 150 }, (_, i) => ({ at: T('2026-12-02T00:00:00') + i * MIN, name: 'tour_open' as const, moduleId: null, stepId: null, target: null, data: null }));
    const p1 = timelineRows('u_a', { ...empty(), events });
    expect(p1.rows).toHaveLength(TIMELINE_PAGE);
    expect(p1.next).toBe(p1.rows[99]!.at);
    const p2 = timelineRows('u_a', { ...empty(), events }, p1.next!);
    expect(p2.rows).toHaveLength(50);
    expect(p2.next).toBeNull();
    expect(new Set([...p1.rows, ...p2.rows].map((r) => r.at)).size).toBe(150);
  });
});

describe('the words (timelineVM)', () => {
  const src = (): TimelineSources => ({
    ...empty(),
    events: [
      { at: T('2026-12-02T09:00:00'), name: 'page_view', moduleId: W0, stepId: 's1', target: null, data: null },
      { at: T('2026-12-02T09:20:00'), name: 'video_complete', moduleId: W0, stepId: 's1', target: 'v1', data: null },
      { at: T('2026-12-03T10:00:00'), name: 'path_switch', moduleId: null, stepId: null, target: null, data: { from: 'claude', to: 'chatgpt' } },
      { at: T('2026-12-03T10:05:00'), name: 'download_module_file', moduleId: W0, stepId: null, target: 'Week 0 Files.zip', data: null },
      { at: T('2026-12-03T10:06:00'), name: 'tour_open', moduleId: null, stepId: null, target: null, data: null },
    ],
    watch: [{ moduleId: W0, videoId: 'v1', watchedS: 372, durationS: 600, visits: 2, lastAt: T('2026-12-02T09:19:00'), completedAt: null }],
    checks: [{ at: T('2026-12-02T09:25:00'), moduleId: W0, stepId: 's1', itemId: 'c1' }],
    turnIns: [{ at: T('2026-12-04T11:00:00'), moduleId: W0, kind: 'live_read' }],
    time: [{ bucket: T('2026-12-02T09:00:00'), moduleId: W0, stepId: 's1', surface: 'step', seconds: 1080 }],
    signIns: [{ day: '2026-12-01', count: 1 }],
    lastSignIn: T('2026-12-04T10:00:00'),
  });

  it('says each item as § 12.7 does, newest first, grouped by program day', () => {
    const d = db();
    const vm = timelineVM(d, model(d), timelineRows('u_a', src()).rows, NO_TIMELINE_FILTERS);
    expect(vm.days.map((g) => g.label)).toEqual(['Friday, December 4', 'Thursday, December 3', 'Wednesday, December 2', 'Tuesday, December 1']);
    expect(vm.days.flatMap((g) => g.items.map((x) => (x.extra ? `${x.text} · ${x.extra}` : x.text)))).toEqual([
      'Turned In Week 0, Step 2',
      'Opened LMS Tour',
      'Downloaded Week 0 Files.zip',
      'Switched To ChatGPT Path',
      'Checked Watch the orientation',
      'Finished How a Week Runs',
      'Watched 62 Percent Of How a Week Runs · 6 min',
      'Active 18 Min On Week 0, Step 1',
      'Opened Week 0, Step 1',
      'Signed In',
    ]);
    // The day-only sign-in has no time; the rest are MT / CT stamps.
    const items = vm.days.flatMap((g) => g.items);
    expect(items.at(-1)!.when).toBeNull();
    expect(items[0]!.when).toMatch(/MT \/ .* CT/);
  });

  it('groups by the program day (Central), not the viewer’s', () => {
    const d = db();
    // 23:30 MT on Dec 2 is 00:30 CT on Dec 3.
    const rows = timelineRows('u_a', { ...empty(), events: [{ at: T('2026-12-02T23:30:00'), name: 'tour_open', moduleId: null, stepId: null, target: null, data: null }] }).rows;
    expect(timelineVM(d, model(d), rows, NO_TIMELINE_FILTERS).days[0]!.day).toBe('2026-12-03');
  });

  it('filters by chips and week; sign-ins only with no chip on', () => {
    const d = db();
    const rows = timelineRows('u_a', src()).rows;
    const kinds = (chips: Parameters<typeof timelineVM>[3]['chips'], week: number | null = null) =>
      timelineVM(d, model(d), rows, { chips, week }).days.flatMap((g) => g.items.map((x) => x.kind));
    expect(kinds(['Watching'])).toEqual(['finish', 'watch']);
    expect(kinds(['Clicks'])).toEqual(['click', 'click', 'click']);
    expect(kinds(['Steps'])).toEqual(['turn', 'check', 'open']);
    expect(kinds(['Time'])).toEqual(['time']);
    expect(kinds(['Watching', 'Time'])).toEqual(['finish', 'watch', 'time']);
    expect(kinds([], 0)).toEqual(['turn', 'click', 'check', 'finish', 'watch', 'time', 'open']);
    expect(kinds([], 1)).toEqual([]);
    const vm = timelineVM(d, model(d), rows, { chips: ['Time'], week: null });
    expect([vm.total, vm.shown]).toEqual([10, 1]);
  });

  it('marks the step the drawer was opened at', () => {
    const d = db();
    const rows = timelineRows('u_a', src()).rows;
    const vm = timelineVM(d, model(d), rows, NO_TIMELINE_FILTERS, `${W0}:s1`);
    expect(vm.atHasItems).toBe(true);
    expect(vm.days.flatMap((g) => g.items).filter((x) => x.stepKey === `${W0}:s1`).map((x) => x.kind)).toEqual(['check', 'finish', 'watch', 'time', 'open']);
    expect(timelineVM(d, model(d), [], NO_TIMELINE_FILTERS, `${W0}:s2`).atHasItems).toBe(false);
  });

  it('has nothing to show for a learner with nothing recorded', () => {
    const d = db();
    const vm = timelineVM(d, model(d), timelineRows('u_a', empty()).rows, NO_TIMELINE_FILTERS);
    expect([vm.days, vm.total]).toEqual([[], 0]);
  });
});
