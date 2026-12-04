// D-278 (Learner Insights): Cohort › Insights' parity data, the mockup's own (handoff/admin-mockup/insights-screens.jsx,
// `INS_WEEKS`, `INS_VIDS`, `INS_PPL0`). FIXTURE ONLY, as the rest of `parity-r2-db.ts` is: used for
// `/admin/cohort/:id/insights` with `?parity=r2`, never in the http build.
//
// Every learner is made up and marked "(made up)", as the mockup marks them; their teams are the mockup's two sample
// teams. The one test learner is Accelerator Test. What each did is the mockup's: each open week's steps (D done, P
// partial, O opened, - nothing) and the watched percent of the videos on their path. Opened is the page views the click
// log would hold (D-280, `fixture-opened.ts`); the mockup's made-up time and clicks wait for PR 5 and PR 6.

import type { AIEmployee, ChecklistMark, Db, Learner, LearnerRole, Step, VideoProgress } from '@ai/core';

type PathBlock = NonNullable<NonNullable<Step['paths']>['claude']>['blocks'][number];
import { P6_W0_STEPS, P6_WK_STEPS } from './parity-r2';
import { setFixtureOpened } from './fixture-opened';

const COHORT = 'dec26';
/** Mon, Nov 23, 2026, 12:00 AM MT: the mockup's day 0. */
const D0 = Date.UTC(2026, 10, 23, 7);
const at = (day: number, minutes: number): number => D0 + day * 86_400_000 + minutes * 60_000;

/** `INS_WEEKS`: four weeks of the run, their step counts and when each opens (day, minutes, MT). */
const WEEKS: readonly (readonly [id: string, n: number, title: string, steps: number, opens: number])[] = [
  ['accelerator-week-0', 0, 'Foundations', 8, at(0, 9 * 60)],
  ['accelerator-week-1', 1, 'Where the Money Goes', 7, at(6, 720)],
  ['accelerator-week-2', 2, 'Leads That Pay', 7, at(13, 720)],
  ['accelerator-week-3', 3, 'Numbers on the 5th', 6, at(20, 720)],
];

/** `INS_VIDS`: [id, title, week, step, path (null for both), seconds, slot in a learner's `vid`]. */
const VIDS: readonly (readonly [string, string, number, number, 'claude' | 'chatgpt' | null, number, number])[] = [
  ['v01', 'Orientation: How a Week Runs', 0, 2, null, 860, 0],
  ['v02', 'Get Your AI Ready', 0, 4, 'claude', 545, 1],
  ['v03', 'Get Your AI Ready', 0, 4, 'chatgpt', 520, 1],
  ['v04', 'Set Up Your AI Brain', 0, 5, 'claude', 730, 2],
  ['v05', 'Set Up Your AI Brain', 0, 5, 'chatgpt', 690, 2],
  ['v06', 'Where the Money Goes: The Week Ahead', 1, 1, null, 405, 3],
  ['v07', 'Map Your Spend Walkthrough', 1, 3, 'claude', 972, 4],
  ['v08', 'Map Your Spend Walkthrough', 1, 3, 'chatgpt', 950, 4],
  ['v09', 'Reading the Rubric', 1, 4, null, 330, 5],
  ['v10', 'Leads That Pay: The Week Ahead', 2, 1, null, 425, 6],
  ['v11', 'Lead Source Review Walkthrough', 2, 3, 'claude', 1060, 7],
  ['v12', 'Lead Source Review Walkthrough', 2, 3, 'chatgpt', 1025, 7],
];

interface Person {
  id: string;
  n: string;
  team: 'ins_northline' | 'ins_sample' | null;
  role: LearnerRole;
  path: 'claude' | 'chatgpt';
  test?: boolean;
  /** Minutes after midnight MT they usually start. */
  h: number;
  days: readonly number[];
  vid: readonly number[];
  st: readonly string[];
}

/** `INS_PPL0`, the mockup's roster, word for word. */
const PEOPLE: readonly Person[] = [
  { id: 'u_2001', n: 'Alex Morgan (made up)', team: 'ins_northline', role: 'Team Owner', path: 'claude', h: 590, days: [0, 2, 6, 7, 8, 9, 10, 13, 14, 15], vid: [100, 92, 74, 100, 81, 62, 45, 0], st: ['DDDDDDDD', 'DDDDPO-', 'DO-----'] },
  { id: 'u_3101', n: 'Riley Chen (made up)', team: 'ins_northline', role: 'Operations Lead', path: 'claude', h: 582, days: [0, 1, 2, 4, 6, 7, 8, 9, 10, 11, 13, 14, 15], vid: [100, 100, 100, 100, 96, 100, 100, 58], st: ['DDDDDDDD', 'DDDDDDP', 'DOP----'] },
  { id: 'u_3102', n: 'Casey Brooks (made up)', team: 'ins_northline', role: 'Sales Agent', path: 'chatgpt', h: 790, days: [1, 6, 8, 9, 11, 14], vid: [88, 64, 40, 70, 33, 0, 12, 0], st: ['DDDDDPO-', 'DPPO---', 'P------'] },
  { id: 'u_3103', n: 'Morgan Ellis (made up)', team: 'ins_northline', role: 'Sales Agent', path: 'claude', h: 1085, days: [2, 6, 7], vid: [41, 18, 0, 22, 0, 0, 0, 0], st: ['DDPO----', 'P------', '-------'] },
  { id: 'u_3104', n: 'Quinn Harlow (made up)', team: 'ins_northline', role: 'Sales Agent', path: 'chatgpt', h: 0, days: [], vid: [0, 0, 0, 0, 0, 0, 0, 0], st: ['--------', '-------', '-------'] },
  { id: 'u_2002', n: 'Jordan Avery (made up)', team: 'ins_sample', role: 'Team Owner', path: 'chatgpt', h: 455, days: [0, 6, 9, 10, 14], vid: [22, 9, 14, 31, 11, 0, 6, 0], st: ['DDDDDDP-', 'DDPO---', 'P------'] },
  { id: 'u_2003', n: 'Dana Whitlock (made up)', team: 'ins_sample', role: 'Operations Lead', path: 'chatgpt', h: 620, days: [0, 1, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], vid: [100, 100, 97, 100, 100, 91, 100, 34], st: ['DDDDDDDD', 'DDDDDDD', 'DOP----'] },
  { id: 'u_3105', n: 'Tatum Reyes (made up)', team: 'ins_sample', role: 'Sales Agent', path: 'claude', h: 930, days: [1, 6, 8, 9, 13, 15], vid: [100, 77, 52, 95, 48, 20, 38, 0], st: ['DDDDDDDP', 'DDPPO--', 'PO-----'] },
  { id: 'u_3106', n: 'Emery Vance (made up)', team: 'ins_sample', role: 'Sales Agent', path: 'claude', h: 1155, days: [0, 6], vid: [56, 23, 0, 12, 0, 0, 0, 0], st: ['DPOP----', 'P------', '-------'] },
  { id: 'u_acctest', n: 'Accelerator Test', team: null, role: 'Sales Agent', path: 'claude', test: true, h: 665, days: [8, 9, 13, 15], vid: [100, 100, 100, 100, 100, 100, 72, 18], st: ['DDDDDDDD', 'DDDPO--', 'POP----'] },
];

/** A day's start for one learner, as the mockup varies it. */
const startOf = (p: Person, i: number, d: number): number => (d === 8 ? p.h : p.h + ((d * 37 + i * 11) % 50) - 15);

const words = (n: number) => (n === 0 ? P6_W0_STEPS : P6_WK_STEPS);

/** A week's steps: two checks on each path, and the mockup's videos on the paths that show them. */
function stepsOf(week: number, count: number): Step[] {
  return Array.from({ length: count }, (_, i): Step => {
    const [title, who, time, done] = words(week)[i % words(week).length]!;
    const s = i + 1;
    const vids = VIDS.filter(([, , w, st]) => w === week && st === s);
    const path = (p: 'claude' | 'chatgpt') => ({
      blocks: [
        { type: 'check', id: `c${s}a`, title: `${title}, part one` },
        { type: 'check', id: `c${s}b`, title: `${title}, part two` },
        ...vids
          .filter(([, , , , vp]) => vp === null || vp === p)
          .map(([id, t, , , , len]) => ({ type: 'video', id, title: t, source: { url: `https://videos.example/${id}` }, durationS: len })),
      ] as PathBlock[],
    });
    return { id: `c${s}`, text: title, ch: title, mins: 0, t: 0, hint: '', who, timeLabel: time, doneWhen: done, paths: { claude: path('claude'), chatgpt: path('chatgpt') } };
  });
}

/** Cohort › Insights' snapshot: the four weeks, December's run of them, and the mockup's roster. */
export function insightsDb(db: Db, courseWeeks: readonly AIEmployee[]): void {
  const base = new Map(courseWeeks.map((m) => [m.id, m]));
  const weeks = WEEKS.map(([id, n, , count]): AIEmployee => ({ ...base.get(id)!, checklist: stepsOf(n, count) }));
  db.modules = [...db.modules.filter((m) => !WEEKS.some(([id]) => id === m.id)), ...weeks];
  db.cohorts[0]!.run = WEEKS.map(([moduleId, n, , , opensAt]) => ({ moduleId, n, opensAt, dueAt: null }));
  db.teams = [
    ...db.teams,
    { id: 'ins_northline', name: 'Northline Realty', ownerId: 'u_2001', seats: 7 },
    { id: 'ins_sample', name: 'Sample Team', ownerId: 'u_2002', seats: 7 },
  ];
  // D-280: each "O" cell is a step the learner opened and did nothing else on.
  setFixtureOpened(
    PEOPLE.flatMap((p) => WEEKS.slice(0, 3).flatMap(([moduleId, n, , count]) => Array.from({ length: count }, (_, s) => s + 1).filter((s) => p.st[n]?.[s - 1] === 'O').map((s) => ({ userId: p.id, step: `${moduleId}:c${s}` })))),
  );
  const users = PEOPLE.map((p, i): Learner => {
    const last = p.days.length ? at(p.days[p.days.length - 1]!, startOf(p, i, p.days[p.days.length - 1]!)) : null;
    const progress: Learner['progress'] = {};
    const checks: ChecklistMark[] = [];
    WEEKS.slice(0, 3).forEach(([moduleId, n, , count]) => {
      const done: string[] = [];
      const day = p.days.find((d) => d >= [0, 6, 13][n]!) ?? p.days[0] ?? 0;
      for (let s = 1; s <= count; s++) {
        const c = p.st[n]?.[s - 1];
        if (c === 'D') done.push(`c${s}`);
        if (c === 'P') checks.push({ moduleId, stepId: `c${s}`, itemId: `c${s}a`, checked: true, checkedAt: at(day, startOf(p, i, day) + 5 + s * 4), auto: false });
      }
      if (done.length) progress[moduleId] = { steps: done, builtAt: null, deployedAt: null, runtime: null };
    });
    const videoProgress: VideoProgress[] = VIDS.filter(([, , , , vp]) => vp === null || vp === p.path).flatMap(([id, , w, s, , len, slot]) => {
      const pct = p.vid[slot] ?? 0;
      const day = p.days.find((d) => d >= [0, 6, 13][w]!);
      if (!pct || day === undefined) return [];
      return [{ moduleId: WEEKS[w]![0], videoId: id, maxPct: pct / 100, lastPositionS: Math.min(len, Math.round(len * Math.min(1, pct / 100 + 0.04))), updatedAt: at(day, startOf(p, i, day) + 8 + s * 5) }];
    });
    return {
      id: p.id,
      name: p.n,
      email: p.test ? 'accelerator-test@amplifiedimpact.io' : `${p.id}@example.test`,
      tier: 'team',
      role: p.role,
      teamId: p.team,
      cohortId: COHORT,
      joined: at(0, 0),
      last,
      status: 'active',
      progress,
      checks,
      videoProgress,
      coursePrefs: [{ key: 'path', value: p.path, updatedAt: at(0, 0) }],
      ...(p.test ? { test: true } : {}),
    } as Learner;
  });
  db.users = [...db.users, ...users];
  db.roster = { ...(db.roster ?? {}), [COHORT]: { teams: ['ins_northline', 'ins_sample'], learners: PEOPLE.filter((p) => !p.test).map((p) => p.id) } };
}
