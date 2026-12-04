// D-278 (SPEC-learner-insights.md § 12): Cohort › Insights' view-models. Pure, over a small hand-made cohort: two weeks
// (Week 0 open, Week 1 locked), three learners, a test learner, and the usage rows the API would hand in.
import { describe, expect, it } from 'vitest';
import {
  NO_PEOPLE_FILTERS,
  NO_STEPS_FILTERS,
  NO_USAGE_FILTERS,
  NO_VIDEO_FILTERS,
  blankModule,
  clockOf,
  dayLong,
  dayShort,
  insightsLearners,
  insightsModel,
  insightsTiles,
  learnerFacts,
  minutesLabel,
  peopleFilterLabel,
  peopleVM,
  rangeDays,
  seed,
  stepsVM,
  usageDayVM,
  usageVM,
  videoDrawerVM,
  videoWhere,
  videosVM,
} from '../src';
import type { AIEmployee, Db, InsightsData, Learner, Step } from '../src';
import { acceleratorModuleId } from '../src/accelerator';

const T = (s: string): number => Date.parse(`${s}-07:00`);
const NOW = T('2026-12-08T16:00:00');
const DAY = 86_400_000;

const video = (id: string, title: string, durationS = 600) => ({ type: 'video' as const, id, title, durationS, source: { upload: `u/${id}.mp4` } });
const check = (id: string) => ({ type: 'check' as const, id, text: `Do ${id}` });
const step = (id: string, text: string, claude: unknown[], chatgpt?: unknown[]): Step =>
  ({ id, text, ch: '', mins: 10, t: 0, hint: '', paths: { claude: { blocks: claude }, ...(chatgpt ? { chatgpt: { blocks: chatgpt } } : {}) } }) as unknown as Step;

function week(n: number, title: string, opens: number | null, steps: Step[]): AIEmployee {
  const m = blankModule(n, NOW);
  return {
    ...m,
    id: acceleratorModuleId(n),
    name: `Week ${n}`,
    kind: 'week',
    status: opens === null ? 'published' : 'scheduled',
    opens,
    checklist: steps,
    course: { week: n, title, media: [] } as unknown as AIEmployee['course'],
  };
}

const learner = (id: string, name: string, teamId: string | null, o: Partial<Learner> = {}): Learner => ({
  id,
  name,
  email: `${id}@example.test`,
  tier: 'team',
  role: 'Agent',
  teamId,
  cohortId: 'dec26',
  joined: T('2026-11-20T09:00:00'),
  last: null,
  status: 'active',
  progress: {},
  ...o,
});

function cohort(): Db {
  const db = seed('live');
  const w0 = week(0, 'Foundations', null, [
    step('s1', 'Orientation', [video('v1', 'Orientation: How a Week Runs'), check('c1')], [video('v1', 'Orientation: How a Week Runs'), check('c1')]),
    step('s2', 'Get Your AI Ready', [video('v2c', 'Get Your AI Ready'), check('c2')], [video('v2g', 'Get Your AI Ready'), check('c2')]),
    step('s3', 'Set Up Your AI Brain', [check('c3a'), check('c3b')], [check('c3a'), check('c3b')]),
  ]);
  const w1 = week(1, 'Where the Money Goes', T('2026-12-10T12:00:00'), [step('s1', 'Map Your Spend', [video('v3', 'Walkthrough')])]);
  db.modules = [w0, w1];
  db.teams = [
    { id: 't_north', name: 'Northline Realty', ownerId: 'u_alex', seats: 5 },
    { id: 't_sample', name: 'Sample Team', ownerId: 'u_jordan', seats: 5 },
  ];
  const W0 = acceleratorModuleId(0);
  db.users = [
    learner('u_alex', 'Alex Morgan', 't_north', {
      last: NOW - 2 * DAY,
      progress: { [W0]: { steps: ['s1'], builtAt: null, deployedAt: null, runtime: null } },
      checks: [
        { moduleId: W0, stepId: 's3', itemId: 'c3a', checked: true, checkedAt: NOW - 2 * DAY, auto: false },
        { moduleId: W0, stepId: 's3', itemId: 'c3b', checked: true, checkedAt: NOW - 2 * DAY, auto: false },
      ],
      videoProgress: [
        { moduleId: W0, videoId: 'v1', maxPct: 0.95, lastPositionS: 590, updatedAt: NOW - 2 * DAY },
        { moduleId: W0, videoId: 'v2c', maxPct: 0.4, lastPositionS: 240, updatedAt: NOW - 3 * DAY },
      ],
    }),
    learner('u_casey', 'Casey Brooks', 't_north', {
      last: NOW - 10 * DAY,
      coursePrefs: [{ key: 'path', value: 'chatgpt', updatedAt: NOW - 10 * DAY }],
      checks: [{ moduleId: W0, stepId: 's2', itemId: 'c2', checked: true, checkedAt: NOW - 10 * DAY, auto: false }],
    }),
    learner('u_jordan', 'Jordan Avery', 't_sample'),
    learner('u_test', 'Accelerator Test', null, { test: true, last: NOW - DAY, videoProgress: [{ moduleId: W0, videoId: 'v1', maxPct: 1, lastPositionS: 600, updatedAt: NOW - DAY }] }),
    learner('u_jan', 'Someone In January', 't_sample', { cohortId: 'jan27' }),
  ];
  delete db.roster;
  return db;
}

const data = (rows: InsightsData['usage']['rows'] = []): InsightsData => ({
  summary: { cohortId: 'dec26', trackingStartedAt: null, lessonPlaysSince: null },
  usage: { cohortId: 'dec26', from: '2026-12-01', to: '2026-12-08', rows },
});

const model = (o: Partial<Parameters<typeof insightsModel>[0]> = {}) => insightsModel({ db: cohort(), cohortId: 'dec26', now: NOW, range: '7d', showTest: false, data: data(), ...o });

describe('who Insights counts (the one roster rule, D-267)', () => {
  it('counts the cohort’s learners and leaves the test account out', () => {
    expect(model().learners.map((l) => l.id)).toEqual(['u_alex', 'u_casey', 'u_jordan']);
  });
  it('adds the test learner when Show Test Accounts is on', () => {
    const m = model({ showTest: true });
    expect(m.learners.map((l) => l.id)).toEqual(['u_alex', 'u_casey', 'u_jordan', 'u_test']);
    expect(m.learners.find((l) => l.id === 'u_test')).toMatchObject({ test: true, team: 'Test Account' });
  });
  it('reads the roster when the snapshot has one, never Cohort.enrolled', () => {
    const db = cohort();
    db.roster = { dec26: { teams: ['t_north'], learners: ['u_alex'] } };
    expect(insightsLearners(db, 'dec26', false).map((u) => u.id)).toEqual(['u_alex']);
    expect(insightsLearners(db, 'dec26', true).map((u) => u.id)).toEqual(['u_alex', 'u_test']);
  });
  it('drops usage rows of people who do not count', () => {
    const m = model({ data: data([{ userId: 'u_test', day: '2026-12-07', signIns: 1, joins: 0, guideOpens: 0, lessonPlays: 0 }]) });
    expect(m.usage).toEqual([]);
  });
});

describe('weeks, steps and videos', () => {
  it('reads the run: Week 0 open, Week 1 locked until it opens', () => {
    const m = model();
    expect(m.weeks.map((w) => [w.n, w.title, w.open, w.steps.length])).toEqual([
      [0, 'Foundations', true, 3],
      [1, 'Where the Money Goes', false, 1],
    ]);
    expect(m.openSteps.map((s) => s.key)).toEqual(['accelerator-week-0:s1', 'accelerator-week-0:s2', 'accelerator-week-0:s3']);
  });
  it('a video on both paths is both paths’; one on a path is that path’s', () => {
    const m = model();
    expect(m.videos.map((v) => [v.videoId, v.path, videoWhere(v)])).toEqual([
      ['v1', null, 'Week 0, Step 1, Both Paths'],
      ['v2c', 'claude', 'Week 0, Step 2, Claude Path'],
      ['v2g', 'chatgpt', 'Week 0, Step 2, ChatGPT Path'],
      ['v3', null, 'Week 1, Step 1, Both Paths'],
    ]);
  });
  it('a learner sees only their path’s videos', () => {
    const m = model();
    const v2c = m.videos.find((v) => v.videoId === 'v2c')!;
    expect(m.rec('u_alex', v2c.key)).toMatchObject({ pct: 40, status: 'Partial', far: 240 });
    expect(m.rec('u_casey', v2c.key)).toBeNull();
  });
  it('Finished is 90 percent', () => {
    const m = model();
    const v1 = m.videos.find((v) => v.videoId === 'v1')!;
    expect(m.rec('u_alex', v1.key)!.status).toBe('Finished');
    expect(m.rec('u_jordan', v1.key)).toMatchObject({ pct: 0, status: 'Not Started', far: null, lastAt: 0 });
  });
});

describe('the heatmap’s states (§ 12.3)', () => {
  it('Done from a verified step or every check; Partial from a check or a video; Locked before the week opens', () => {
    const m = model();
    const k = (n: number, s: string) => `${acceleratorModuleId(n)}:${s}`;
    expect(m.state('u_alex', k(0, 's1'))).toBe('done');
    expect(m.state('u_alex', k(0, 's2'))).toBe('partial');
    expect(m.state('u_alex', k(0, 's3'))).toBe('done');
    expect(m.state('u_casey', k(0, 's2'))).toBe('done');
    expect(m.state('u_jordan', k(0, 's1'))).toBe('none');
    expect(m.state('u_alex', k(1, 's1'))).toBe('locked');
  });
  it('a removed step reads Not Started, and does not throw', () => {
    expect(model().state('u_alex', 'accelerator-week-0:gone')).toBe('none');
  });
  it('rows sort by last active, % Done counts the rows shown, and teams roll up', () => {
    const vm = stepsVM(model(), NO_STEPS_FILTERS);
    expect(vm.rows.map((r) => r.name)).toEqual(['Alex Morgan', 'Casey Brooks', 'Jordan Avery']);
    expect(vm.columns.map((c) => c.pctDone)).toEqual([33, 33, 33, null]);
    expect(vm.weeks).toEqual([
      { n: 0, title: 'Foundations', open: true, span: 3 },
      { n: 1, title: 'Where the Money Goes', open: false, span: 1 },
    ]);
    expect(vm.rows[0]!.cells[0]!.label).toBe('Alex Morgan, Week 0, Step 1: Done');
    const teams = stepsVM(model(), { ...NO_STEPS_FILTERS, mode: 'teams', sort: 'name' });
    expect(teams.rows.map((r) => [r.name, r.sub])).toEqual([
      ['Northline Realty', '2 Learners'],
      ['Sample Team', '1 Learner'],
    ]);
    expect(teams.rows[0]!.cells.map((c) => c.state)).toEqual(['partial', 'partial', 'partial', 'locked']);
    expect(teams.rows[0]!.cells[1]!.label).toBe('Northline Realty, Week 0, Step 2, 1 of 2 done: Partial');
  });
  it('Find a team filters the rows', () => {
    expect(stepsVM(model(), { ...NO_STEPS_FILTERS, q: 'sample' }).rows.map((r) => r.id)).toEqual(['u_jordan']);
  });
  it('an empty cohort says so, and nothing throws', () => {
    const db = cohort();
    db.users = [];
    const m = insightsModel({ db, cohortId: 'dec26', now: NOW, range: '7d', showTest: false, data: null });
    expect(stepsVM(m, NO_STEPS_FILTERS)).toMatchObject({ noLearners: true, rows: [] });
    expect(videosVM(m, NO_VIDEO_FILTERS)).toMatchObject({ noPlays: true, byVideo: [], byLearner: [] });
    expect(insightsTiles(m)).toEqual({ active: 0, n: 0, videoAvg: 0, timeMedian: 0, quiet: 0 });
    expect(usageVM(m, NO_USAGE_FILTERS).none).toBe(true);
  });
  it('no open week: "No steps are open yet."', () => {
    const db = cohort();
    db.modules = db.modules.map((m) => ({ ...m, status: 'scheduled', opens: NOW + DAY }));
    const m = insightsModel({ db, cohortId: 'dec26', now: NOW, range: '7d', showTest: false, data: null });
    expect(stepsVM(m, NO_STEPS_FILTERS).noneOpen).toBe(true);
    expect(videosVM(m, NO_VIDEO_FILTERS).noneOpen).toBe(true);
  });
});

describe('Videos (§ 12.2)', () => {
  it('By Video: n of N out of who can see it, sorted by Not Started, most first', () => {
    const vm = videosVM(model(), NO_VIDEO_FILTERS);
    expect(vm.byVideo.map((r) => [r.video.videoId, r.started, r.finished, r.notStarted, r.n, r.median])).toEqual([
      ['v1', 1, 1, 2, 3, 0],
      ['v2c', 1, 0, 1, 2, 20],
      ['v2g', 0, 0, 1, 1, 0],
    ]);
  });
  it('By Learner: lowest average first', () => {
    const vm = videosVM(model(), NO_VIDEO_FILTERS);
    expect(vm.byLearner.map((r) => [r.learner.id, r.started, r.n, Math.round(r.avg)])).toEqual([
      ['u_casey', 0, 2, 0],
      ['u_jordan', 0, 2, 0],
      ['u_alex', 2, 2, 68],
    ]);
  });
  it('filters: path, status, week and Find', () => {
    expect(videosVM(model(), { ...NO_VIDEO_FILTERS, path: 'chatgpt' }).byVideo.map((r) => r.video.videoId)).toEqual(['v1', 'v2g']);
    expect(videosVM(model(), { ...NO_VIDEO_FILTERS, status: 'Finished' }).byVideo.map((r) => r.video.videoId)).toEqual(['v1']);
    expect(videosVM(model(), { ...NO_VIDEO_FILTERS, week: 1 }).byVideo).toEqual([]);
    expect(videosVM(model(), { ...NO_VIDEO_FILTERS, q: 'zzz' }).byVideo).toEqual([]);
  });
  it('the drawer lists who can see it, least watched first, filtered by status', () => {
    const m = model();
    const v1 = m.videos.find((v) => v.videoId === 'v1')!.key;
    expect(videoDrawerVM(m, v1, 'All').map((x) => x.learner.id)).toEqual(['u_casey', 'u_jordan', 'u_alex']);
    expect(videoDrawerVM(m, v1, 'Started').map((x) => x.learner.id)).toEqual(['u_alex']);
    expect(videoDrawerVM(m, v1, 'Not Started').map((x) => x.learner.id)).toEqual(['u_casey', 'u_jordan']);
  });
});

describe('the tiles and People', () => {
  it('Active This Week and Quiet Learners from the last 7 days', () => {
    expect(insightsTiles(model())).toEqual({ active: 1, n: 3, videoAvg: 23, timeMedian: 0, quiet: 2 });
  });
  it('a usage day counts as activity', () => {
    const m = model({ data: data([{ userId: 'u_jordan', day: '2026-12-07', signIns: 1, joins: 0, guideOpens: 0, lessonPlays: 0 }]) });
    expect(insightsTiles(m).active).toBe(2);
  });
  it('People: quietest first, with the chips’ counts', () => {
    const vm = peopleVM(model(), NO_PEOPLE_FILTERS);
    expect(vm.rows.map((r) => r.learner.id)).toEqual(['u_jordan', 'u_casey', 'u_alex']);
    expect([vm.quiet, vm.attention]).toEqual([2, 2]);
    expect(peopleVM(model(), { ...NO_PEOPLE_FILTERS, pf: { k: 'notdone', step: 'accelerator-week-0:s1' } }).rows.map((r) => r.learner.id)).toEqual(['u_jordan', 'u_casey']);
    expect(peopleFilterLabel(model(), { k: 'notdone', step: 'accelerator-week-0:s1' })).toBe('Not Finished: Week 0, Step 1');
  });
  it('facts', () => {
    const m = model();
    expect(learnerFacts(m, m.learners[0]!)).toEqual({ videosFinished: 1, videosTotal: 2, videoAvg: 67.5, stepsDone: 2, stepsTotal: 3, quiet: false, attention: false });
  });
});

describe('Usage (§ 12.8)', () => {
  const rows = [
    { userId: 'u_alex', day: '2026-12-07', signIns: 2, joins: 1, guideOpens: 3, lessonPlays: 1 },
    { userId: 'u_alex', day: '2026-11-20', signIns: 5, joins: 0, guideOpens: 0, lessonPlays: 0 },
    { userId: 'u_casey', day: '2026-12-02', signIns: 1, joins: 0, guideOpens: 0, lessonPlays: 0 },
  ];
  it('counts the range only, fewest sign-ins first, and bars by program day', () => {
    const vm = usageVM(model({ data: data(rows) }), NO_USAGE_FILTERS);
    expect(vm.rows.map((r) => [r.learner.id, r.signIns, r.joins, r.guideOpens, r.lessonPlays])).toEqual([
      ['u_jordan', 0, 0, 0, 0],
      ['u_casey', 1, 0, 0, 0],
      ['u_alex', 2, 1, 3, 1],
    ]);
    expect(vm.days.length).toBe(7);
    expect(vm.days.find((d) => d.day === '2026-12-07')).toEqual({ day: '2026-12-07', signIns: 2, lessonPlays: 1 });
    expect(vm.none).toBe(false);
    expect(usageDayVM(model({ data: data(rows) }), '2026-12-07').map((x) => x.learner.id)).toEqual(['u_alex']);
  });
  it('Whole Cohort starts on the cohort’s first day', () => {
    expect(rangeDays('cohort', NOW, T('2026-12-01T12:00:00'))).toEqual({ from: '2026-12-01', to: '2026-12-08' });
    expect(rangeDays('30d', NOW, null)).toEqual({ from: '2026-11-09', to: '2026-12-08' });
  });
});

describe('the words', () => {
  it('durations, clocks and days', () => {
    expect([minutesLabel(42), minutesLabel(65), minutesLabel(120), minutesLabel(0)]).toEqual(['42 min', '1 h 5 min', '2 h', '0 min']);
    expect(clockOf(605)).toBe('10:05');
    expect(dayShort('2026-12-08')).toBe('Tue, Dec 8');
    expect(dayLong('2026-12-08')).toBe('Tuesday, December 8');
  });
});
