// D-278 (SPEC-learner-insights.md § 12): Cohort › Insights' view-models. Pure, over a small hand-made cohort: two weeks
// (Week 0 open, Week 1 locked), three learners, a test learner, and the usage rows the API would hand in.
import { describe, expect, it } from 'vitest';
import { blankModule, seed } from '../src';
import { NO_CLICKS_FILTERS, NO_PEOPLE_FILTERS, NO_STEPS_FILTERS, NO_USAGE_FILTERS, NO_VIDEO_FILTERS, clickDrawer, clicksVM, clockOf, dayLong, dayShort, insightsLearners, insightsModel, insightsTiles, learnerFacts, minutesLabel, peopleFilterLabel, peopleVM, rangeDays, stepsVM, usageDayVM, usageVM, videoDrawerVM, videoWhere, videosVM } from '../src/cohort-insights';
import type { AIEmployee, Db, Learner, Step } from '../src';
import type { InsightsClickRow, InsightsData, InsightsTimeRow, InsightsWatchRow } from '../src/cohort-insights';
import { acceleratorModuleId } from '../src/accelerator';
import { NO_TIME_FILTERS, timeDrawerVM, timeVM } from '../src/cohort-insights-time';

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

describe('Never Clicked and Opened (D-280, spec §§ 12.3, 12.6)', () => {
  const W0 = acceleratorModuleId(0);
  const W1 = acceleratorModuleId(1);
  const clicksDb = (): Db => {
    const db = cohort();
    // A transcript on Week 0, Step 2; one on locked Week 1 is never listed.
    const t = { upload: 'u/t.vtt' };
    db.modules[0]!.checklist[1] = step('s2', 'Get Your AI Ready', [{ ...video('v2c', 'Get Your AI Ready'), transcript: t }]);
    db.modules[1]!.checklist[0] = step('s1', 'Map Your Spend', [{ ...video('v3', 'Walkthrough'), transcript: t }]);
    db.modules[0]!.files = [{ name: 'brain.json', type: 'JSON', size: '1 KB', desc: '', steps: [] }];
    const res = (id: string, title: string, module?: string) => ({ id, title, desc: '', cat: '', type: 'PDF', tier: 'agent' as const, size: '', dl: 0, updated: 0, exec: false, status: 'published' as const, ...(module ? { module } : {}) });
    db.resources = [res('r_kit', 'Ready Check', W0), res('r_late', 'Rubric', W1), res('r_vault', 'Prompt Library'), { ...res('r_hidden', 'Hidden'), status: 'hidden' }];
    db.sessions = [
      { id: 's_w0', cohortId: 'dec26', n: 1, title: 'Foundations Live Build', start: NOW - DAY, mins: 60, zoom: '', live: false, attended: null, replay: 'ready', views: 0, moduleId: W0 },
      { id: 's_w1', cohortId: 'dec26', n: 2, title: 'Money Live Build', start: NOW + 3 * DAY, mins: 60, zoom: '', live: false, attended: null, replay: null, views: 0, moduleId: W1 },
    ] as Db['sessions'];
    return db;
  };
  const click = (userId: string, name: string, o: { moduleId?: string; target?: string; at?: number } = {}) => ({ userId, name, moduleId: o.moduleId ?? null, target: o.target ?? null, first: o.at ?? NOW - DAY, last: o.at ?? NOW - DAY }) as InsightsClickRow;
  const withClicks = (rows: ReturnType<typeof click>[], opened: { userId: string; step: string }[] = []): InsightsData => ({ ...data(), clicks: { cohortId: 'dec26', rows, opened } });
  const m = (d: InsightsData | null = withClicks([]), showTest = false) => insightsModel({ db: clicksDb(), cohortId: 'dec26', now: NOW, range: '7d', showTest, data: d });

  it('counts, in People’s Clicked, how many of the things each learner clicked, of how many (D-283)', () => {
    const mm = m(withClicks([click('u_alex', 'tour_open'), click('u_alex', 'tour_open', { at: NOW - 2 * DAY }), click('u_alex', 'path_switch'), click('u_casey', 'skill_open', { target: 'k' })]));
    const rows = peopleVM(mm, NO_PEOPLE_FILTERS).rows;
    expect(rows.map((r) => [r.learner.id, r.clicked, r.things])).toEqual([
      ['u_jordan', 0, 9],
      ['u_casey', 1, 9],
      ['u_alex', 2, 9],
    ]);
  });

  it('lists the registry for the open weeks and things on no week, nothing from a locked week or a hidden resource', () => {
    expect(m().things.map((t) => [t.id, t.label, t.kind, t.where])).toEqual([
      [`transcript:${W0}`, 'Transcript', 'Transcript', 'Week 0, Step 2'],
      ['path:all', 'Path Toggle', 'Path Toggle', 'Every Step Page'],
      ['kit:r_kit', 'Ready Check', 'Kit', 'Week 0, Kit'],
      [`files:${W0}`, 'Week 0 Files', 'Download', 'Week 0, Week Page'],
      ['vault:r_vault', 'Prompt Library', 'Download', 'Resource Vault'],
      ['calendar:s_w0', 'Foundations Live Build', 'Calendar', 'Week 0, Schedule'],
      ['replay:s_w0', 'Foundations Live Build', 'Replay', 'Week 0, Schedule'],
      ['skills:all', 'Skill Guides', 'Skill Guide', 'Skills Page'],
      ['tour:all', 'LMS Tour', 'Tour', 'First Sign-In'],
    ]);
  });

  it('counts who clicked each thing, least used first, with the first and last click', () => {
    const vm = clicksVM(
      m(withClicks([
        click('u_alex', 'transcript_open', { moduleId: W0, target: 'v2c', at: NOW - 2 * DAY }),
        click('u_casey', 'transcript_copy', { moduleId: W0, target: 'v2c', at: NOW - DAY }),
        click('u_alex', 'transcript_open', { moduleId: W1, target: 'v3' }),
        click('u_alex', 'tour_open'),
        click('u_alex', 'calendar_add', { target: 's_w0' }),
        click('u_casey', 'calendar_add'),
        click('u_jordan', 'kit_action', { moduleId: W0, target: 'Ready Check' }),
        click('u_alex', 'download_vault', { target: 'r_kit' }),
        click('u_test', 'download_vault', { target: 'r_vault' }),
      ])),
      NO_CLICKS_FILTERS,
    );
    const row = (id: string) => vm.rows.find((r) => r.thing.id === id)!;
    expect(vm.any).toBe(true);
    expect(row(`transcript:${W0}`)).toMatchObject({ n: 3, first: NOW - 2 * DAY, last: NOW - DAY });
    expect(row(`transcript:${W0}`).clickedBy.map((l) => l.id)).toEqual(['u_alex', 'u_casey']);
    expect(row(`transcript:${W0}`).never.map((l) => l.id)).toEqual(['u_jordan']);
    // An Add All (no session) counts for every session.
    expect(row('calendar:s_w0').clickedBy.map((l) => l.id)).toEqual(['u_alex', 'u_casey']);
    // A Kit item: its click in the browser by title, or its download on the server by id.
    expect(row('kit:r_kit').clickedBy.map((l) => l.id)).toEqual(['u_alex', 'u_jordan']);
    // The test learner is not counted unless the switch is on.
    expect(row('vault:r_vault').clickedBy).toEqual([]);
    expect(vm.rows.map((r) => r.clickedBy.length)).toEqual([...vm.rows.map((r) => r.clickedBy.length)].sort((a, b) => a - b));
    expect(vm.weeks).toEqual([0]);
  });

  it('filters by Kind and Week, and opens a thing’s drawer with Clicked and Never', () => {
    const mm = m(withClicks([click('u_alex', 'tour_open')]));
    expect(clicksVM(mm, { kind: 'Tour', week: null }).rows.map((r) => r.thing.id)).toEqual(['tour:all']);
    expect(clicksVM(mm, { kind: null, week: 0 }).rows.every((r) => r.thing.w === 0)).toBe(true);
    expect(clickDrawer(mm, 'tour:all', 'Clicked')!.rows.map((x) => x.learner.id)).toEqual(['u_alex']);
    expect(clickDrawer(mm, 'tour:all', 'Never')!.rows.map((x) => [x.learner.id, x.clicked])).toEqual([['u_casey', false], ['u_jordan', false]]);
    expect(clickDrawer(mm, 'nope', 'All')).toBeNull();
  });

  it('has nothing to show before the click log, and shows Opened only once it is read', () => {
    expect(clicksVM(m(withClicks([])), NO_CLICKS_FILTERS).any).toBe(false);
    const before = m(data());
    expect(before.opened).toBe(false);
    expect(before.state('u_jordan', `${W0}:s1`)).toBe('none');
    const after = m(withClicks([], [{ userId: 'u_jordan', step: `${W0}:s1` }]));
    expect(after.opened).toBe(true);
    expect(after.state('u_jordan', `${W0}:s1`)).toBe('opened');
    // Done and Partial still win over Opened.
    const both = m(withClicks([], [{ userId: 'u_alex', step: `${W0}:s1` }]));
    expect(both.state('u_alex', `${W0}:s1`)).toBe('done');
  });
});

describe('watching added up across visits (D-281, spec § 5.4)', () => {
  const W0 = acceleratorModuleId(0);
  const watchData = (rows: InsightsWatchRow[]): InsightsData => ({ ...data(), videos: { cohortId: 'dec26', rows } });
  const w = (userId: string, videoId: string, watchedS: number, o: Partial<InsightsWatchRow> = {}): InsightsWatchRow => ({ userId, moduleId: W0, videoId, watchedS, durationS: 600, visits: 2, lastAt: NOW - DAY, completedAt: null, ...o });
  const key = (m: ReturnType<typeof model>, videoId: string) => m.videos.find((v) => v.videoId === videoId)!.key;

  it('shows the larger of the longest single visit and every visit added up, with the visits', () => {
    // Alex's longest visit of v2c was 40 percent; two visits add up to 100 percent.
    const m = model({ data: watchData([w('u_alex', 'v2c', 600, { completedAt: NOW - DAY })]) });
    expect(m.rec('u_alex', key(m, 'v2c'))).toMatchObject({ pct: 100, visits: 2, status: 'Finished' });
    // v1: 95 percent in one visit, a smaller union: the single visit wins.
    const m2 = model({ data: watchData([w('u_alex', 'v1', 300)]) });
    expect(m2.rec('u_alex', key(m2, 'v1'))).toMatchObject({ pct: 95, status: 'Finished' });
  });

  it('reads visits as 0 for a learner with no watch row once the rows are read, and as unknown before', () => {
    const m = model({ data: watchData([]) });
    expect(m.rec('u_casey', key(m, 'v1'))!.visits).toBe(0);
    expect(model().rec('u_casey', key(model(), 'v1'))!.visits).toBeNull();
  });

  it('never counts the test learner’s rows unless the switch is on, and tolerates a video with no length', () => {
    const m = model({ data: watchData([w('u_test', 'v1', 600), w('u_alex', 'v2c', 10, { durationS: 0 })]) });
    expect(m.rec('u_alex', key(m, 'v2c'))!.pct).toBe(40);
  });
});

describe('Time (D-282, spec § 12.4)', () => {
  const W0 = acceleratorModuleId(0);
  const tr = (userId: string, day: string, seconds: number, o: Partial<InsightsTimeRow> = {}): InsightsTimeRow => ({ userId, day, moduleId: W0, stepId: 's1', surface: 'step', seconds, watching: 0, last: Date.parse(`${day}T18:00:00Z`), ...o });
  const withTime = (rows: InsightsTimeRow[], started: number | null = T('2026-12-04T09:00:00')): InsightsData => ({ ...data(), summary: { cohortId: 'dec26', trackingStartedAt: started, lessonPlaysSince: null }, time: { cohortId: 'dec26', rows } });
  const rows = [
    tr('u_alex', '2026-12-07', 600, { watching: 240 }),
    tr('u_alex', '2026-12-08', 300),
    tr('u_casey', '2026-12-07', 120, { stepId: 's2' }),
    tr('u_jordan', '2026-12-06', 1200),
    tr('u_jordan', '2026-12-06', 180, { moduleId: '', stepId: '', surface: 'schedule' }),
    tr('u_jordan', '2026-11-20', 3000),
    tr('u_test', '2026-12-07', 9999),
  ];
  const m = () => model({ data: withTime(rows) });

  it('sums each step’s minutes per learner: learners, median, total, longest and who never opened it, most time first', () => {
    const vm = timeVM(m(), NO_TIME_FILTERS);
    expect(vm.steps.map((r) => [r.step.key, r.n, r.med, r.tot, r.max])).toEqual([
      [`${W0}:s1`, 2, 17.5, 35, 20],
      [`${W0}:s2`, 1, 2, 2, 2],
      [`${W0}:s3`, 0, 0, 0, 0],
    ]);
    // Step 3: Alex has it done, Casey and Jordan never opened it (Jordan's time is on Step 1).
    expect(vm.steps[2]!.never).toBe(2);
  });

  it('draws the bars from the day tracking started, and says so when the range starts before it', () => {
    const vm = timeVM(m(), NO_TIME_FILTERS);
    expect(vm.untrackedBefore).toBe('2026-12-04');
    expect(vm.days.map((d) => [d.day, d.min])).toEqual([
      ['2026-12-04', 0],
      ['2026-12-05', 0],
      ['2026-12-06', 23],
      ['2026-12-07', 12],
      ['2026-12-08', 5],
    ]);
  });

  it('shows each surface with its learners, median, total and the share with a video playing', () => {
    const vm = timeVM(m(), NO_TIME_FILTERS);
    expect(vm.surfaces.map((r) => r.surface)).toEqual(['Step', 'Schedule', 'Week Page', 'Kit', 'Vault', 'Skills', 'Community', 'Replay', 'Team', 'Account', 'Other']);
    expect(vm.surfaces[0]).toMatchObject({ n: 3, tot: 37, watch: 4 });
    expect(vm.surfaces[1]).toMatchObject({ n: 1, tot: 3 });
  });

  it('filters by week and surface; a surface other than Step has no step rows', () => {
    expect(timeVM(m(), { week: null, surface: 'Schedule' }).steps).toEqual([]);
    expect(timeVM(m(), { week: 1, surface: null })).toMatchObject({ empty: true, none: false });
  });

  it('says before tracking when nothing was ever recorded, and an empty range apart from that', () => {
    expect(timeVM(model({ data: withTime([], null) }), NO_TIME_FILTERS)).toMatchObject({ none: true, empty: true, untrackedBefore: null });
    expect(timeVM(model({ data: withTime([tr('u_alex', '2026-11-20', 60)]) }), NO_TIME_FILTERS)).toMatchObject({ none: false, empty: true });
  });

  it('opens the learners behind a bar, a step and a surface, most minutes first', () => {
    expect(timeDrawerVM(m(), { what: 'day', day: '2026-12-07', week: null, surface: null }).map((x) => [x.learner.id, x.min, x.watch])).toEqual([
      ['u_alex', 10, 4],
      ['u_casey', 2, 0],
    ]);
    expect(timeDrawerVM(m(), { what: 'step', step: `${W0}:s1`, week: null }).map((x) => [x.learner.id, x.min])).toEqual([
      ['u_jordan', 20],
      ['u_alex', 15],
    ]);
    expect(timeDrawerVM(m(), { what: 'surface', surface: 'Schedule', week: null }).map((x) => x.learner.id)).toEqual(['u_jordan']);
  });

  it('feeds the Time Per Learner tile, People’s Time columns, their filters and Partial', () => {
    const mm = m();
    expect(insightsTiles(mm).timeMedian).toBe(15);
    const people = peopleVM(mm, NO_PEOPLE_FILTERS).rows;
    expect(people.find((r) => r.learner.id === 'u_jordan')).toMatchObject({ minIn: 23, minTotal: 73 });
    expect(peopleVM(mm, { ...NO_PEOPLE_FILTERS, pf: { k: 'timeon', step: `${W0}:s2` } }).rows.map((r) => r.learner.id)).toEqual(['u_casey']);
    expect(peopleVM(mm, { ...NO_PEOPLE_FILTERS, pf: { k: 'surface', surface: 'Schedule' } }).rows.map((r) => r.learner.id)).toEqual(['u_jordan']);
    // Jordan did nothing on Step 1 but spend time there: Partial. Without the time it was Not Started.
    expect(mm.state('u_jordan', `${W0}:s1`)).toBe('partial');
    expect(model().state('u_jordan', `${W0}:s1`)).toBe('none');
    // Time moves Last Active.
    expect(mm.learners.find((l) => l.id === 'u_jordan')!.lastActive).toBe(Date.parse('2026-12-06T18:00:00Z'));
  });

  it('never counts the test learner unless the switch is on', () => {
    expect(m().time.some((r) => r.userId === 'u_test')).toBe(false);
    expect(model({ data: withTime(rows), showTest: true }).seconds('u_test', true)).toBe(9999);
  });
});
