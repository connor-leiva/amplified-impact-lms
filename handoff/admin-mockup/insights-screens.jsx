
/* =====================================================================================================
   Phase 10 (Dec 3, 2026): Cohort › Insights. Where learners spend their time, what they watch, what they
   never click, who comes back, and what one person did. Six views on a segmented control, four tiles above
   them, a Range filter, a Show Test Accounts switch, and a learner drawer from any learner row.
   SPEC-learner-insights.md § 12 is the contract: fields, sorts, filters and empty states are its words.

   Sample data is made up: Northline Realty and Sample Team (the two sample teams the rest of this mockup uses, unmarked
   there too) and invented learners, each marked "(made up)".
   This tab's "now" is Tue, Dec 8, 2026, 4:00 PM MT (the Screen bar's "Cohort: Week 2"): Weeks 0 to 2 are
   open and Week 3 is locked. Tracking shipped Tue, Dec 1, 9:00 AM MT. Before that only progress, checks,
   turn-ins, sign-in days and the longest video visit exist, as in the app today.

   New here, built from this mockup's tokens: the heatmap cell (.hc), the day bars (.cb*), and the Drawer,
   Stamp and Timeline, which are the R2 app's (components/r2/Drawer.tsx, kit.tsx) drawn from this mockup's
   modal and timeline parts, because the mockup has no detail drawer of its own. Everything else is the kit's.
   ===================================================================================================== */

/* ---------- time: minutes since Mon, Nov 23, 2026, 12:00 AM MT (day 0, the setup week opens) ---------- */
const INS_D0 = Date.UTC(2026, 10, 23);
const insDay = d => new Date(INS_D0 + d * 864e5);
const INS_NOW = 15 * 1440 + 16 * 60;      // Tue, Dec 8, 4:00 PM MT
const INS_SHIP = 8 * 1440 + 9 * 60;       // Tue, Dec 1, 9:00 AM MT: tracking shipped
const INS_DAYF = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const insHm = m => { const h = Math.floor(m / 60) % 24; return ((h + 11) % 12 + 1) + ':' + String(m % 60).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM'); };
/* adminStamp: "Dec 8, 9:14 AM MT / 10:14 AM CT" */
const insStamp = t => { const d = insDay(Math.floor(t / 1440)), m = t % 1440; return MON[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + insHm(m) + ' MT / ' + insHm(m + 60) + ' CT'; };
const insDayS = d => { const x = insDay(d); return DOW[x.getUTCDay()] + ', ' + MON[x.getUTCMonth()] + ' ' + x.getUTCDate(); };
const insDayM = d => { const x = insDay(d); return MON[x.getUTCMonth()] + ' ' + x.getUTCDate(); };
const insDayL = d => { const x = insDay(d); return INS_DAYF[x.getUTCDay()] + ', ' + MONF[x.getUTCMonth()] + ' ' + x.getUTCDate(); };
/* durations print as "42 min" or "1 h 5 min" */
const insDur = m => { m = Math.round(m); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : ''); };
const insMs = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const insHsh = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
const insMed = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };
const insSum = a => a.reduce((x, y) => x + y, 0);
const insNom = s => { const h = /(\d+) hr/.exec(s), m = /(\d+) min/.exec(s); return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0); };
const INS_SHIP_S = insStamp(INS_SHIP);

/* ---------- the run: weeks and their steps (the program's, from ia-screens.jsx) ---------- */
const INS_WKDAY = [0, 6, 13, 20];
const INS_WEEKS = [0, 1, 2, 3].map(n => ({ n, t: libOf(n).t, at: [9 * 60, 6 * 1440 + 720, 13 * 1440 + 720, 20 * 1440 + 720][n],
  steps: (n === 0 ? W0_STEPS : WK_STEPS).slice(0, [8, 7, 7, 6][n]).map((s, i) => ({ w: n, s: i + 1, t: s[0], key: n + '.' + (i + 1), nom: insNom(s[2]) })) }));
INS_WEEKS.forEach(w => { w.open = w.at <= INS_NOW; });
const INS_STEPS = INS_WEEKS.flatMap(w => w.steps);
const insStepOf = key => INS_STEPS.find(s => s.key === key);
const insStepL = s => 'Week ' + s.w + ', Step ' + s.s;
const INS_OPENW = INS_WEEKS.filter(w => w.open);
const INS_WEEK_OPTS = ['All Weeks', ...INS_OPENW.map(w => 'Week ' + w.n)];
const insWk = v => v === 'All Weeks' ? null : +v.slice(5);

/* ---------- videos: one row per video a learner can play; a path's video is seen by that path only ---------- */
const INS_VIDS = [
  ['v01', 'Orientation: How a Week Runs', 0, 2, null, 860, 0],
  ['v02', 'Get Your AI Ready', 0, 4, 'Claude', 545, 1], ['v03', 'Get Your AI Ready', 0, 4, 'ChatGPT', 520, 1],
  ['v04', 'Set Up Your AI Brain', 0, 5, 'Claude', 730, 2], ['v05', 'Set Up Your AI Brain', 0, 5, 'ChatGPT', 690, 2],
  ['v06', 'Where the Money Goes: The Week Ahead', 1, 1, null, 405, 3],
  ['v07', 'Map Your Spend Walkthrough', 1, 3, 'Claude', 972, 4], ['v08', 'Map Your Spend Walkthrough', 1, 3, 'ChatGPT', 950, 4],
  ['v09', 'Reading the Rubric', 1, 4, null, 330, 5],
  ['v10', 'Leads That Pay: The Week Ahead', 2, 1, null, 425, 6],
  ['v11', 'Lead Source Review Walkthrough', 2, 3, 'Claude', 1060, 7], ['v12', 'Lead Source Review Walkthrough', 2, 3, 'ChatGPT', 1025, 7],
].map(([id, t, w, s, path, len, slot]) => ({ id, t, w, s, path, len, slot, key: w + '.' + s }));
const insWhere = v => 'Week ' + v.w + ', Step ' + v.s + ', ' + (v.path ? v.path + ' Path' : 'Both Paths');

/* ---------- INSIGHT_TARGETS: every thing worth clicking. Adding one is one line. [id, label, kind, where, week, how popular] ---------- */
const INS_TARGETS = [
  ['tr0', 'Transcript', 'Transcript', 'Week 0, Step 2', 0, 0],
  ['tr1', 'Transcript', 'Transcript', 'Week 1, Step 3', 1, .3],
  ['tr2', 'Transcript', 'Transcript', 'Week 2, Step 3', 2, .2],
  ['path', 'Path Toggle', 'Path Toggle', 'Every Step Page', null, .9],
  ['k01', 'Ready Check', 'Kit', 'Week 0, Kit', 0, .5],
  ['k02', 'Guardrails Card', 'Kit', 'Week 0, Kit', 0, .12],
  ['k11', 'Map Your Spend Skill', 'Kit', 'Week 1, Kit', 1, .98],
  ['k12', 'Report Template', 'Kit', 'Week 1, Kit', 1, .6],
  ['k13', 'Rubric', 'Kit', 'Week 1, Kit', 1, .35],
  ['k21', 'Lead Source Review Skill', 'Kit', 'Week 2, Kit', 2, .6],
  ['k22', 'Report Template', 'Kit', 'Week 2, Kit', 2, .2],
  ['f0', 'Week 0 Files', 'Download', 'Week 0, Week Page', 0, .45],
  ['f1', 'Week 1 Files', 'Download', 'Week 1, Week Page', 1, .7],
  ['f2', 'Week 2 Files', 'Download', 'Week 2, Week Page', 2, .35],
  ['va1', 'Standard Chart of Accounts', 'Download', 'Resource Vault', null, .45],
  ['va2', 'Lead Source Standard', 'Download', 'Resource Vault', null, .3],
  ['va3', 'Prompt Library', 'Download', 'Resource Vault', null, 0],
  ['c11', 'Map Your Spend Live Build', 'Calendar', 'Week 1, Schedule', 1, .85],
  ['c12', 'Map Your Spend Office Hours', 'Calendar', 'Week 1, Schedule', 1, .45],
  ['c21', 'Lead Source Review Live Build', 'Calendar', 'Week 2, Schedule', 2, .55],
  ['c22', 'Lead Source Review Office Hours', 'Calendar', 'Week 2, Schedule', 2, .1],
  ['r11', 'Map Your Spend Live Build', 'Replay', 'Week 1, Schedule', 1, 1],
  ['r12', 'Map Your Spend Office Hours', 'Replay', 'Week 1, Schedule', 1, 0],
  ['sg', 'Skill Guides', 'Skill Guide', 'Skills Page', null, .5],
  ['tour', 'LMS Tour', 'Tour', 'First Sign-In', null, 1],
].map(([id, label, kind, where, w, pop]) => ({ id, label, kind, where, w, pop }));
const INS_KINDS = ['All Kinds', 'Download', 'Transcript', 'Calendar', 'Path Toggle', 'Kit', 'Replay', 'Skill Guide', 'Tour'];
const insClickText = (g, p) => ({ Download: 'Downloaded ' + g.label, Kit: 'Downloaded ' + g.label, Transcript: 'Opened Transcript', Calendar: 'Added ' + g.label + ' To Calendar', 'Path Toggle': 'Switched To ' + p.path + ' Path', Replay: 'Played ' + g.label + ' Replay', 'Skill Guide': 'Opened Skill Guides', Tour: 'Opened LMS Tour' })[g.kind];
const INS_SURF = ['Step', 'Week Page', 'Schedule', 'Kit', 'Vault', 'Skills', 'Community', 'Replay', 'Team', 'Account', 'Other'];

/* ---------- the roster (made up). st: each open week's steps, D done, P partial, O opened, - not started.
   vid: watched percent of the eight videos on the learner's path, in order. days: active program days. ---------- */
const INS_PPL0 = [
  { id: 'u_2001', n: 'Alex Morgan (made up)', team: 'Northline Realty', role: 'Owner', path: 'Claude', h: 590, eng: .75, joins: [9, 10], days: [0, 2, 6, 7, 8, 9, 10, 13, 14, 15], vid: [100, 92, 74, 100, 81, 62, 45, 0], st: ['DDDDDDDD', 'DDDDPO-', 'DO-----'] },
  { id: 'u_3101', n: 'Riley Chen (made up)', team: 'Northline Realty', role: 'AI Implementer', path: 'Claude', h: 582, eng: .95, joins: [9, 10], days: [0, 1, 2, 4, 6, 7, 8, 9, 10, 11, 13, 14, 15], vid: [100, 100, 100, 100, 96, 100, 100, 58], st: ['DDDDDDDD', 'DDDDDDP', 'DOP----'] },
  { id: 'u_3102', n: 'Casey Brooks (made up)', team: 'Northline Realty', role: 'Agent', path: 'ChatGPT', h: 790, eng: .55, joins: [], days: [1, 6, 8, 9, 11, 14], vid: [88, 64, 40, 70, 33, 0, 12, 0], st: ['DDDDDPO-', 'DPPO---', 'P------'] },
  { id: 'u_3103', n: 'Morgan Ellis (made up)', team: 'Northline Realty', role: 'Agent', path: 'Claude', h: 1085, eng: .2, joins: [], days: [2, 6, 7], vid: [41, 18, 0, 22, 0, 0, 0, 0], st: ['DDPO----', 'P------', '-------'] },
  { id: 'u_3104', n: 'Quinn Harlow (made up)', team: 'Northline Realty', role: 'Agent', path: 'ChatGPT', h: 0, eng: 0, joins: [], days: [], vid: [0, 0, 0, 0, 0, 0, 0, 0], st: ['--------', '-------', '-------'] },
  { id: 'u_2002', n: 'Jordan Avery (made up)', team: 'Sample Team', role: 'Owner', path: 'ChatGPT', h: 455, eng: .45, joins: [9], days: [0, 6, 9, 10, 14], vid: [22, 9, 14, 31, 11, 0, 6, 0], st: ['DDDDDDP-', 'DDPO---', 'P------'] },
  { id: 'u_2003', n: 'Dana Whitlock (made up)', team: 'Sample Team', role: 'AI Implementer', path: 'ChatGPT', h: 620, eng: .85, joins: [9, 10], days: [0, 1, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], vid: [100, 100, 97, 100, 100, 91, 100, 34], st: ['DDDDDDDD', 'DDDDDDD', 'DOP----'] },
  { id: 'u_3105', n: 'Tatum Reyes (made up)', team: 'Sample Team', role: 'Agent', path: 'Claude', h: 930, eng: .6, joins: [9], days: [1, 6, 8, 9, 13, 15], vid: [100, 77, 52, 95, 48, 20, 38, 0], st: ['DDDDDDDP', 'DDPPO--', 'PO-----'] },
  { id: 'u_3106', n: 'Emery Vance (made up)', team: 'Sample Team', role: 'Agent', path: 'Claude', h: 1155, eng: .3, joins: [], days: [0, 6], vid: [56, 23, 0, 12, 0, 0, 0, 0], st: ['DPOP----', 'P------', '-------'] },
  { id: 'u_test', n: 'Accelerator Test', team: 'Test Account', role: 'Test Learner', path: 'Claude', test: true, h: 665, eng: .7, joins: [9], days: [8, 9, 13, 15], vid: [100, 100, 100, 100, 100, 100, 72, 18], st: ['DDDDDDDD', 'DDDPO--', 'POP----'] },
];

/* what each learner did, laid out once: video visits, active time, the timeline, daily usage and clicks */
function insBuild(p, i) {
  const x = { ...p, i, vids: [], time: [], tl: [], use: {}, clk: {}, seq: 0 };
  const start = d => d === 8 ? p.h : p.h + ((d * 37 + i * 11) % 50) - 15;
  const at = (d, off) => d * 1440 + start(d) + off;
  const use = d => x.use[d] || (x.use[d] = { si: 0, sj: 0, sg: 0, lp: 0 });
  /* before tracking only checks and turn-ins have a time; everything else starts at INS_SHIP */
  const tl = (t, kind, text, w, key, extra) => { if (t >= INS_SHIP || kind === 'check' || kind === 'turn') x.tl.push({ t, kind, text, w, key, extra, seq: x.seq++ }); };
  const tm = (t, d, w, key, sf, min, watch = 0) => { if (d >= 8 && min > 0) x.time.push({ t, d, w, key, sf, min, watch }); };
  const opened = {};
  const open = (t, d, s) => { if (opened[d + '|' + s.key]) return; opened[d + '|' + s.key] = 1; tl(t, 'open', 'Opened ' + insStepL(s), s.w, s.key); };
  p.days.forEach(d => { const u = use(d); u.si = 1 + (insHsh(i, d) > .78 ? 1 : 0); u.sg = Math.round(3 * p.eng * insHsh(i + 2, d)); tl(at(d, 0), 'sign', 'Signed In', null, null); });
  p.joins.forEach(d => { use(d).sj++; tl(d * 1440 + 718, 'join', 'Joined ' + (d === 9 ? 'Map Your Spend Live Build' : 'Map Your Spend Office Hours'), 1, d === 9 ? '1.2' : '1.6'); });
  /* steps: each touched step is worked on one of the learner's days after its week opens */
  [0, 1, 2].forEach(w => {
    const ds = p.days.filter(d => d >= INS_WKDAY[w]), wk = INS_WEEKS[w], touched = wk.steps.filter(s => p.st[w][s.s - 1] !== '-');
    const span = Math.max(1, Math.round(ds.length * .6));
    touched.forEach((s, k) => {
      let d = ds[Math.min(ds.length - 1, Math.floor(k * span / touched.length))];
      if (s.key === '1.2' && p.joins.includes(9)) d = 9;
      if (d === undefined) return;
      const c = p.st[w][s.s - 1], t0 = at(d, 5 + s.s * 4), live = /Live Build|Office Hours/.test(s.t);
      let min = c === 'O' ? 1 + Math.round(2 * insHsh(i, s.s + w * 9)) : live ? 4 + Math.round(4 * insHsh(i, s.s)) : s.nom * (c === 'D' ? .55 + .55 * insHsh(i, s.s + w) : .2 + .3 * insHsh(i, s.s + w)) * (.55 + .6 * p.eng);
      min = Math.max(1, Math.round(Math.min(min, 45)));
      open(t0, d, s);
      tm(t0 + min, d, w, s.key, 'Step', min);
      if (c === 'D') { tl(t0 + min + 1, 'check', 'Checked ' + s.t, w, s.key); if (s.key === '1.5') tl(t0 + min + 2, 'turn', 'Turned In ' + insStepL(s), w, s.key); }
    });
  });
  /* videos: watched spans added up across visits; one timeline item per visit */
  INS_VIDS.filter(v => !v.path || v.path === p.path).forEach(v => {
    const pct = p.vid[v.slot] || 0, rec = { v, pct, visits: 0, far: 0, last: 0, st: pct >= 90 ? 'Finished' : pct > 0 ? 'Partial' : 'Not Started' };
    x.vids.push(rec);
    const ds = p.days.filter(d => d >= INS_WKDAY[v.w]);
    if (!pct || !ds.length) return;
    const nv = pct >= 90 ? 1 + (insHsh(i, v.slot + 20) > .5 ? 1 : 0) : 1 + Math.floor(insHsh(i, v.slot + 30) * 3);
    const span = Math.max(1, Math.round(ds.length * .6)), s0 = Math.min(ds.length - 1, Math.floor((v.s - 1) / INS_WEEKS[v.w].steps.length * span));
    for (let k = 0; k < nv; k++) {
      const d = ds[Math.min(ds.length - 1, s0 + k)], t = at(d, 8 + v.s * 5 + k * 3), p1 = Math.round(pct * (k + 1) / nv), mins = Math.max(1, Math.round(pct / nv / 100 * v.len / 60));
      rec.visits++; rec.last = t + mins;
      if (d >= 8) { use(d).lp++; tm(t + mins, d, v.w, v.key, 'Step', mins, mins); open(t, d, insStepOf(v.key)); }
      tl(t + mins, 'watch', 'Watched ' + p1 + ' Percent Of ' + v.t, v.w, v.key, mins + ' min');
      if (p1 >= 90 && Math.round(pct * k / nv) < 90) tl(t + mins, 'finish', 'Finished ' + v.t, v.w, v.key);
    }
    rec.far = Math.min(v.len, Math.round(v.len * Math.min(1, pct / 100 + .04)));
  });
  /* the rest of a day: time on the other surfaces */
  p.days.filter(d => d >= 8).forEach(d => {
    const w = d >= 13 ? 2 : 1, h = n => insHsh(i + n, d * 3 + n), t = at(d, 55);
    tm(t, d, w, null, 'Week Page', 2 + Math.round(4 * h(1)));
    tm(t, d, null, null, 'Schedule', 1 + Math.round(2 * h(2)) + (d === 9 ? 2 : 0));
    tm(t, d, w, null, 'Kit', Math.round(7 * h(3) * p.eng));
    tm(t, d, null, null, 'Vault', h(4) > .6 ? 1 + Math.round(3 * h(5)) : 0);
    tm(t, d, null, null, 'Skills', Math.round(9 * h(6) * p.eng));
    tm(t, d, null, null, 'Community', h(7) > .5 ? Math.round(6 * h(8)) : 0);
    if (d >= 10 && h(9) > .5) { const m = 5 + Math.round(14 * h(10)); tm(t + 20, d, 1, null, 'Replay', m, m); }
    tm(t, d, null, null, 'Team', h(11) > .7 ? 1 : 0);
    tm(t, d, null, null, 'Account', h(12) > .85 ? 1 : 0);
    tm(t, d, null, null, 'Other', h(13) > .8 ? 1 : 0);
  });
  /* clicks on the tracked things; downloads and join clicks are the server's, the rest the browser's */
  const click = (t, g) => { x.clk[g.id] = t; tl(t, 'click', insClickText(g, p), g.w, null); };
  INS_TARGETS.forEach((g, j) => {
    if (g.kind === 'Replay') { const r = g.pop && x.time.find(z => z.sf === 'Replay'); if (r) click(r.t - r.min, g); return; }
    if (g.kind === 'Tour') { if (p.days[0] >= 8) click(at(p.days[0], 1), g); return; }
    if (g.kind === 'Path Toggle' && p.path !== 'ChatGPT') return;
    const ds = p.days.filter(d => d >= Math.max(8, g.w === null ? 0 : INS_WKDAY[g.w]));
    if (!ds.length || !g.pop || insHsh(i + 3, j + 5) >= g.pop * (.35 + .85 * p.eng)) return;
    click(at(ds[Math.floor(insHsh(i + 7, j + 1) * ds.length)], 15 + j * 2), g);
  });
  /* "Active 18 Min On Week 1, Step 2": a day's time on a step, collapsed */
  const runs = {};
  x.time.filter(z => z.sf === 'Step').forEach(z => { const k = z.d + '|' + z.key; const r = runs[k] || (runs[k] = { t: 0, w: z.w, key: z.key, min: 0 }); r.min += z.min; r.t = Math.max(r.t, z.t); });
  Object.values(runs).forEach(r => tl(r.t + 1, 'time', 'Active ' + r.min + ' Min On ' + insStepL(insStepOf(r.key)), r.w, r.key));
  /* who they are now */
  const last = p.days[p.days.length - 1];
  x.lastSign = last === undefined ? 0 : at(last, 0);
  x.lastT = last === undefined ? 0 : at(last, 0) + Math.max(12, insSum(x.time.filter(z => z.d === last).map(z => z.min)));
  x.done = INS_OPENW.reduce((a, w) => a + [...p.st[w.n]].filter(c => c === 'D').length, 0);
  x.vN = x.vids.length; x.vFin = x.vids.filter(r => r.pct >= 90).length; x.vAvg = x.vN ? insSum(x.vids.map(r => r.pct)) / x.vN : 0;
  x.predates = p.days.some(d => d < 8);
  return x;
}
const INS_PPL = INS_PPL0.map(insBuild);
const INS_STEP_N = INS_OPENW.reduce((a, w) => a + w.steps.length, 0);
const INS_TGT_OPEN = INS_TARGETS.filter(g => g.w === null || INS_WEEKS[g.w].open);
const insState = (p, s) => INS_WEEKS[s.w].open ? p.st[s.w][s.s - 1] : 'L';

/* ---------- Range: program days (America/Chicago), day 15 is today ---------- */
const INS_RANGES = ['Last 7 Days', 'Last 30 Days', 'Whole Cohort'];
const insRange = r => r === 'Last 7 Days' ? [9, 15] : r === 'Last 30 Days' ? [-14, 15] : [0, 15];

/* the roster as the switch and the Range see it. One roster rule: test accounts out unless the switch is on. */
function insModel(test, range, empty) {
  const [from, to] = insRange(range), inR = d => d >= from && d <= to;
  const ppl = (empty ? [] : INS_PPL.filter(p => test || !p.test)).map(p => {
    const u = Object.entries(p.use).filter(([d]) => inR(+d)).map(e => e[1]);
    const act7 = p.days.some(d => d >= 9);
    return { ...p, tIn: insSum(p.time.filter(z => inR(z.d)).map(z => z.min)), tTot: insSum(p.time.map(z => z.min)), act7, quiet: !act7, attn: p.vAvg < 25,
      si: insSum(u.map(x => x.si)), sj: insSum(u.map(x => x.sj)), sg: insSum(u.map(x => x.sg)), lp: insSum(u.map(x => x.lp)), nClk: INS_TGT_OPEN.filter(g => p.clk[g.id]).length };
  });
  const first = ppl.flatMap(p => p.tl.filter(x => x.t >= INS_SHIP).map(x => x.t));
  return { ppl, N: ppl.length, from, to, inR, range, tStart: first.length ? Math.min(...first) : null,
    active: ppl.filter(p => p.act7).length, quiet: ppl.filter(p => p.quiet).length,
    vAvg: ppl.length ? insSum(ppl.map(p => p.vAvg)) / ppl.length : 0, tMed: insMed(ppl.map(p => p.tIn)) };
}
const insFind = (p, q) => !q || (p.n + ' ' + p.team).toLowerCase().includes(q.toLowerCase());

/* ---------- small pieces ---------- */
/* a number that opens the list it counts (ADMIN-RESTRUCTURE-SPEC § 4 rule 1): the kit's link, data-number on it */
const NumLk = ({ v, on, title }) => <button type="button" className="lk nl tn" data-number="" title={title} onClick={e => { e.stopPropagation(); on(); }}>{v}</button>;
/* the R2 app's Stamp (kit.tsx): MT and CT never break apart; "two" is a table's narrow column */
function Stamp({ v, two }) {
  const i = v.indexOf(' MT / ');
  if (i < 0) return v;
  if (two) return <span className="tz2"><span>{v.slice(0, i)}</span><span className="me">{v.slice(i + 1)}</span></span>;
  return <>{v.split(/(\d{1,2}:\d{2} [AP]M MT \/|\d{1,2}:\d{2} [AP]M CT)/).map((p, j) => j % 2 ? <span key={j} style={{ whiteSpace: 'nowrap' }}>{p}</span> : p)}</>;
}
/* the R2 app's Timeline (kit.tsx), on the mockup's .tl */
const Timeline = ({ items }) => <>{items.map(a => <div key={a.key} className={'tl' + (a.hit ? ' hit' : '')} data-step={a.step || undefined}><div>{a.text}</div><div className="me mo"><Stamp v={a.when} /></div></div>)}</>;
/* the R2 app's Drawer (components/r2/Drawer.tsx), drawn from this mockup's modal parts: a panel from the right */
function Drawer({ title, description, leading, children, foot, onClose, width = 440 }) {
  const close = useRef(null);
  useEffect(() => { const was = document.activeElement; if (close.current) close.current.focus(); return () => { if (was && was.focus) was.focus(); }; }, []);
  useEffect(() => { const k = e => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return <div className="scrim dws" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="modal dwp" role="dialog" aria-modal="true" aria-label={title} data-drawer="open" style={{ width }}>
      <div className="mh">{leading}<div className="col" style={{ gap: 0, flex: 1, minWidth: 0 }}><h2 className="el">{title}</h2>{description && <span className="me el">{description}</span>}</div><button ref={close} type="button" className="ib" aria-label="Close" onClick={onClose}><I n="x" /></button></div>
      <div className="dwb col">{children}</div>
      {foot && <div className="mf">{foot}</div>}
    </div>
  </div>;
}
/* an empty card: the spec's words, and Clear Filters when filters made it empty */
const InsEmpty = ({ ic, t, b, clear }) => <section className="cd"><Empty ic={ic} t={t} b={b} cta={clear ? 'Clear Filters' : undefined} on={clear} /></section>;
const insNoMatch = clear => <InsEmpty ic="search" t="Nothing matches these filters." clear={clear} />;
/* a column marked hide drops at 390. hide: 'lap' also drops at 1024 when it doesn't fit, as the kit's Table does; hide: 'ph' only at 390 */
const insCols = (cols, ph) => ph ? cols.filter(c => !c.hide) : cols;
const insTwoP = p => <Two a={<>{p.n}{p.test && <> <Pill v="Test" tone="" /></>}</>} b={p.team} />;
const insLast = t => t ? <Stamp v={insStamp(t)} two /> : 'Never';
/* Seg: p3-model's segmented control, named */
const InsSeg = ({ label, v, on, opts }) => <span className="sgm" role="group" aria-label={label}>{opts.map(o => <button key={o[0]} type="button" className={v === o[0] ? 'on' : ''} aria-pressed={v === o[0]} onClick={() => on(o[0])}>{o[1]}</button>)}</span>;

/* the heatmap cell: new, from tokens. A glyph and a word in its name; never colour alone. */
const INS_HS = { D: ['done', 'Done'], P: ['part', 'Partial'], O: ['open', 'Opened'], '-': ['none', 'Not Started'], L: ['lock', 'Locked'] };
const HGlyph = ({ c }) => c === 'D' ? <I n="check" s={12} w={2.6} /> : c === 'L' ? <I n="lock" s={11} /> : <i className={'hg ' + INS_HS[c][0]} />;
function HCell({ c, label, dim, on }) {
  const [cls, word] = INS_HS[c];
  if (c === 'L' || !on) return <span className={'hc ' + cls + (dim ? ' dim' : '')} role="img" aria-label={label + ': ' + word} title={label + ': ' + word}><HGlyph c={c} /></span>;
  return <button type="button" className={'hc ' + cls + (dim ? ' dim' : '')} aria-label={label + ': ' + word} title={label + ': ' + word} onClick={on}><HGlyph c={c} /></button>;
}

/* bars by program day: one series (labelled) or two (a legend). Each day is a button that opens who it counts. */
function InsBars({ days, series, onDay, label }) {
  const { ph } = useC();
  const max = Math.max(1, ...days.flatMap(d => series.map(s => s.v(d))));
  const every = Math.ceil(days.length / (ph ? 4 : 9));
  return <div>
    <div className="cbs" role="group" aria-label={label}>{days.map(d => <button key={d} type="button" className="cbg" data-number="" aria-label={insDayS(d) + ': ' + series.map(s => s.v(d) + ' ' + s.unit).join(', ')} onClick={() => onDay(d)}>
      {series.map(s => <span key={s.l} className="cbc">{series.length === 1 && <span className="cbv tn">{s.v(d)}</span>}<i className="cbr" style={{ height: (s.v(d) / max) * 100 + '%', background: s.c, opacity: s.v(d) ? 1 : 0 }} /></span>)}
      <span className="cbt">{insDayS(d)} · {series.map(s => s.v(d) + ' ' + s.unit).join(' · ')}</span></button>)}</div>
    <div className="cbx" aria-hidden="true">{days.map((d, i) => <span key={d}>{i % every === 0 || i === days.length - 1 ? (ph ? insDayM(d) : insDayS(d)) : ''}</span>)}</div>
  </div>;
}

/* ===================================================================================================== */
const INS_VIEWS = [['videos', 'Videos'], ['steps', 'Steps'], ['time', 'Time'], ['people', 'People'], ['clicks', 'Never Clicked'], ['usage', 'Usage']];
const INS_F0 = { q: '', team: 'All Teams', week: 'All Weeks', path: 'All Paths', status: 'All Statuses', kind: 'All Kinds', surface: 'All Surfaces', hl: 'All States', pf: null };

function CohortInsights() {
  const { route, ds } = useC();
  const [r0, m0] = String(route.tab || 'videos').split('-');
  const [view, setView] = useState(r0 === 'timeline' ? 'people' : INS_VIEWS.some(v => v[0] === r0) ? r0 : 'videos');
  const [vmode, setVmode] = useState(r0 === 'videos' && m0 === 'learner' ? 'learner' : 'video');
  const [smode, setSmode] = useState(r0 === 'steps' && m0 === 'teams' ? 'teams' : 'learners');
  const [sort, setSort] = useState('Sort By Last Active');
  const [range, setRange] = useState('Last 7 Days'), [test, setTest] = useState(false);
  const [f, setF0] = useState(INS_F0);
  const [dr, setDr] = useState(() => r0 === 'timeline' ? [{ k: 'learner', id: 'u_3101' }] : []);
  const setF = p => setF0(x => ({ ...x, ...p }));
  const clear = () => setF0(INS_F0);
  /* the Screen bar's "State: no results" sets filters that match nothing; leaving it clears them */
  const was = useRef(null);
  useEffect(() => { if (ds === 'nomatch') setF0({ ...INS_F0, q: 'Wren', week: 'Week 2', surface: 'Replay', kind: 'Replay' }); else if (was.current === 'nomatch') setF0(INS_F0); was.current = ds; }, [ds]);
  const m = insModel(test, range, ds === 'empty');
  const load = ds === 'loading', err = ds === 'error';
  const filtered = Object.keys(INS_F0).some(k => f[k] !== INS_F0[k]);
  const open = o => setDr([o]), push = o => setDr(s => [...s, o]);
  const toPeople = (pf, extra) => { setF0({ ...INS_F0, ...extra, pf }); setView('people'); setDr([]); };
  const api = { m, f, setF, clear, filtered, open, push, toPeople, load, err, range };
  const tile = (l, v, sub, go) => <Stat l={l} v={load ? <span className="sk" style={{ display: 'block', width: 72, height: 18, marginTop: 7 }} /> : err ? 'Unavailable' : <span data-number="">{v}</span>} sub={sub} go={load || err ? undefined : go} />;
  return <div className="col">
    <Head d={load ? <span className="sk" style={{ display: 'inline-block', width: 300 }} /> : <span className="me">Tracking started: {m.tStart ? <Stamp v={insStamp(m.tStart)} /> : 'Not started yet'}</span>}
      right={<><Sel label="Range" v={range} on={setRange} opts={INS_RANGES} /><label className="ckr tsw"><input type="checkbox" role="switch" aria-checked={test} checked={test} onChange={e => setTest(e.target.checked)} /><span>Show Test Accounts</span></label></>} />
    <div className="g4 ins4">
      {tile('Active This Week', m.active + ' of ' + m.N, 'Any time or event in the last 7 days', () => toPeople({ k: 'active' }))}
      {tile('Video Watched', Math.round(m.vAvg) + '%', 'Average of each learner\'s videos', () => { setView('videos'); setVmode('learner'); })}
      {tile('Time Per Learner', insDur(m.tMed), 'Median active time, ' + range, () => setView('time'))}
      {tile('Quiet Learners', String(m.quiet), 'No activity in 7 days', () => toPeople({ k: 'quiet' }))}
    </div>
    <Tabs v={view} on={setView} tabs={INS_VIEWS} />
    {view === 'videos' && <InsVideos {...api} vmode={vmode} setVmode={setVmode} />}
    {view === 'steps' && <InsSteps {...api} smode={smode} setSmode={setSmode} sort={sort} setSort={setSort} />}
    {view === 'time' && <InsTime {...api} />}
    {view === 'people' && <InsPeople {...api} />}
    {view === 'clicks' && <InsClicks {...api} />}
    {view === 'usage' && <InsUsage {...api} />}
    {dr.length > 0 && <InsDrawer key={dr.length + JSON.stringify(dr[dr.length - 1])} m={m} stack={dr} push={push} back={() => setDr(s => s.slice(0, -1))} close={() => setDr([])} />}
  </div>;
}

/* ---------- Videos: are they watching, and how much? ---------- */
function InsVideos({ m, f, setF, clear, filtered, open, load, err, vmode, setVmode }) {
  const { ph } = useC();
  const wk = insWk(f.week), path = f.path === 'All Paths' ? null : f.path;
  const L = m.ppl.filter(p => insFind(p, f.q) && (!path || p.path === path));
  const V = INS_VIDS.filter(v => INS_WEEKS[v.w].open && (wk === null || v.w === wk) && (!path || !v.path || v.path === path));
  const recs = v => L.map(p => ({ p, r: p.vids.find(r => r.v === v) })).filter(x => x.r);
  const byV = V.map(v => { const rs = recs(v), s = rs.filter(x => x.r.pct > 0).length, last = Math.max(0, ...rs.map(x => x.r.last));
    return { v, N: rs.length, s, fin: rs.filter(x => x.r.pct >= 90).length, ns: rs.length - s, med: insMed(rs.map(x => x.r.pct)), last, sts: rs.map(x => x.r.st) }; })
    .filter(r => r.N && (f.status === 'All Statuses' || r.sts.includes(f.status))).sort((a, b) => b.ns - a.ns || a.v.w - b.v.w || a.v.s - b.v.s);
  const byL = L.map(p => { const rs = p.vids.filter(r => V.includes(r.v));
    return { p, n: p.n, team: p.team, N: rs.length, s: rs.filter(r => r.pct > 0).length, fin: rs.filter(r => r.pct >= 90).length, avg: rs.length ? insSum(rs.map(r => r.pct)) / rs.length : 0, last: Math.max(0, ...rs.map(r => r.last)), sts: rs.map(r => r.st) }; })
    .filter(r => r.N && (f.status === 'All Statuses' || r.sts.includes(f.status))).sort((a, b) => a.avg - b.avg);
  const openV = (v, st) => open({ k: 'video', id: v.id, st: st || 'All' });
  const anyOpen = INS_VIDS.some(v => INS_WEEKS[v.w].open), anyPlay = m.ppl.some(p => p.vids.some(r => r.pct > 0));
  const rows = vmode === 'video' ? byV : byL;
  const body = load || err ? null : !anyOpen ? <InsEmpty ic="play" t="No videos are open yet. They show here when week 1 opens." /> : !anyPlay ? <InsEmpty ic="play" t="No one has pressed play yet." /> : !rows.length ? insNoMatch(clear) : null;
  return <div className="col">
    <div className="row"><InsSeg label="Videos" v={vmode} on={setVmode} opts={[['video', 'By Video'], ['learner', 'By Learner']]} />
      <Sel label="Week" v={f.week} on={v => setF({ week: v })} opts={INS_WEEK_OPTS} /><Sel label="Path" v={f.path} on={v => setF({ path: v })} opts={['All Paths', 'Claude', 'ChatGPT']} />
      <Sel label="Status" v={f.status} on={v => setF({ status: v })} opts={['All Statuses', 'Not Started', 'Partial', 'Finished']} /><Find v={f.q} on={v => setF({ q: v })} ph="Find a learner or team" /></div>
    {body || (vmode === 'video'
      ? <Table rows={byV} onRow={r => openV(r.v)} cols={insCols([
          { k: 'v', l: 'Video', w: 'minmax(220px,2fr)', sv: r => r.v.t, r: r => <Two a={r.v.t} b={insWhere(r.v)} /> },
          { k: 's', l: 'Started', w: '88px', r: r => <NumLk v={r.s + ' of ' + r.N} title="Opens who started it" on={() => openV(r.v, 'Started')} /> },
          { k: 'fin', l: 'Finished', w: '88px', r: r => <NumLk v={r.fin + ' of ' + r.N} title="Opens who finished it" on={() => openV(r.v, 'Finished')} /> },
          { k: 'med', l: 'Median Watched', w: '168px', r: r => <span className="row nw" style={{ gap: 10, width: '100%' }}><PBar v={r.med} max={100} /><NumLk v={Math.round(r.med) + '%'} title="Opens everyone's watched percent" on={() => openV(r.v)} /></span> },
          { k: 'ns', l: 'Not Started', w: '100px', r: r => <NumLk v={r.ns} title="Opens who hasn't started it" on={() => openV(r.v, 'Not Started')} /> },
          { k: 'last', l: 'Last Watched', w: '150px', hide: 'lap', r: r => insLast(r.last) }], ph)} />
      : <Table rows={byL} onRow={r => open({ k: 'learner', id: r.p.id, kinds: ['Watching'] })} cols={insCols([
          { k: 'n', l: 'Learner', w: 'minmax(190px,1.4fr)', r: r => <span className="w5 el">{r.n}</span> },
          { k: 'team', l: 'Team', w: 'minmax(160px,1fr)', hide: 'lap', r: r => <span className="el s2">{r.team}</span> },
          { k: 's', l: 'Videos Started', w: '120px', r: r => <NumLk v={r.s + ' of ' + r.N} on={() => open({ k: 'learner', id: r.p.id, kinds: ['Watching'] })} /> },
          { k: 'fin', l: 'Videos Finished', w: '124px', r: r => <NumLk v={r.fin} on={() => open({ k: 'learner', id: r.p.id, kinds: ['Watching'] })} /> },
          { k: 'avg', l: 'Average Watched', w: '168px', r: r => <span className="row nw" style={{ gap: 10, width: '100%' }}><PBar v={r.avg} max={100} /><NumLk v={Math.round(r.avg) + '%'} on={() => open({ k: 'learner', id: r.p.id, kinds: ['Watching'] })} /></span> },
          { k: 'last', l: 'Last Watched', w: '150px', hide: 'lap', r: r => insLast(r.last) }], ph)} />)}
    <p className="me">Watched is the share of the video played, added up across visits. Before <Stamp v={INS_SHIP_S} />, only the longest single visit is known.</p>
  </div>;
}

/* ---------- Steps: where does the cohort stall? ---------- */
function InsSteps({ m, f, setF, clear, open, toPeople, load, err, smode, setSmode, sort, setSort }) {
  const wk = insWk(f.week), W = INS_WEEKS.filter(w => wk === null || w.n === wk), cols = W.flatMap(w => w.steps);
  const hl = f.hl === 'All States' ? null : Object.keys(INS_HS).find(c => INS_HS[c][1] === f.hl);
  const L = m.ppl.filter(p => !f.q || p.team.toLowerCase().includes(f.q.toLowerCase()));
  const sorter = sort === 'Sort By Name' ? (a, b) => a.n.localeCompare(b.n) : sort === 'Sort By Progress' ? (a, b) => b.done - a.done : (a, b) => b.lastT - a.lastT;
  const teams = [...new Set(L.map(p => p.team))].map(t => { const ms = L.filter(p => p.team === t); return { id: t, n: t, ms, done: insSum(ms.map(p => p.done)) / ms.length, lastT: Math.max(...ms.map(p => p.lastT)) }; });
  const rows = smode === 'teams' ? teams.sort(sorter) : [...L].sort(sorter);
  const teamCell = (r, s) => { if (!INS_WEEKS[s.w].open) return ['L', '']; const cs = r.ms.map(p => insState(p, s)), dn = cs.filter(c => c === 'D').length;
    return [dn === cs.length ? 'D' : cs.some(c => c === 'D' || c === 'P') ? 'P' : cs.includes('O') ? 'O' : '-', ', ' + dn + ' of ' + cs.length + ' done']; };
  let body = null;
  if (err) body = <div className="cd"><ErrBox /></div>;
  else if (load) body = <Skel n={6} />;
  else if (!INS_OPENW.length) body = <InsEmpty ic="curriculum" t="No steps are open yet." />;
  else if (!m.ppl.length) body = <InsEmpty ic="learners" t="No learners in this cohort yet." />;
  else if (!rows.length) body = insNoMatch(clear);
  return <div className="col">
    <div className="row"><InsSeg label="Rows" v={smode} on={setSmode} opts={[['learners', 'Learners'], ['teams', 'Teams']]} />
      <Sel label="Week" v={f.week} on={v => setF({ week: v })} opts={['All Weeks', ...INS_WEEKS.map(w => 'Week ' + w.n)]} />
      <Sel label="Highlight" v={f.hl} on={v => setF({ hl: v })} opts={['All States', 'Done', 'Partial', 'Opened', 'Not Started', 'Locked']} />
      <Sel label="Sort Rows" v={sort} on={setSort} opts={['Sort By Last Active', 'Sort By Name', 'Sort By Progress']} /><Find v={f.q} on={v => setF({ q: v })} ph="Find a team" /></div>
    {body || <section className="cd">
      <div className="hmw" role="region" aria-label="Step heatmap" tabIndex={0}>
        <table className="hm">
          <colgroup><col className="c0" />{cols.map(s => <col key={s.key} className="cs" />)}</colgroup>
          <thead>
            <tr className="hr1"><th className="hn" scope="col"><span className="me">{smode === 'teams' ? 'Team' : 'Learner'}</span></th>{W.map(w => <th key={w.n} colSpan={w.steps.length} scope="colgroup" className="hw wb" title={'Week ' + w.n + ': ' + w.t + (w.open ? '' : '. Locked until it opens.')}>Week {w.n}: {w.t}</th>)}</tr>
            <tr className="hr2"><th className="hn"><span className="me">Step</span></th>{cols.map(s => <th key={s.key} scope="col" className={'hs' + (s.s === 1 ? ' wb' : '')} title={insStepL(s) + ': ' + s.t}>{s.s}</th>)}</tr>
            <tr className="hr3"><th className="hn"><span className="me">% Done</span></th>{cols.map(s => { const n = L.filter(p => insState(p, s) === 'D').length;
              return <th key={s.key} className={'hp' + (s.s === 1 ? ' wb' : '')}>{INS_WEEKS[s.w].open && L.length ? <button type="button" className="lk nl tn" data-number="" title={Math.round(n / L.length * 100) + '% done. Opens who has not finished ' + insStepL(s)} onClick={() => toPeople({ k: 'notdone', key: s.key }, f.q ? { q: f.q } : undefined)}>{Math.round(n / L.length * 100)}</button> : <span className="mu" aria-label="Locked"><I n="lock" s={11} /></span>}</th>; })}</tr>
          </thead>
          <tbody>{rows.map(r => <tr key={r.id}>
            <th className="hn" scope="row">{smode === 'teams' ? <><span className="w5 el" style={{ display: 'block' }}>{r.n}</span><span className="me el" style={{ display: 'block' }}><NumLk v={r.ms.length + ' Learners'} title="Opens People for this team" on={() => toPeople(null, { team: r.n })} /></span></>
              : <><button type="button" className="lk el" style={{ display: 'block' }} onClick={() => open({ k: 'learner', id: r.id })}>{r.n}</button><span className="me el" style={{ display: 'block' }}>{r.team}</span></>}</th>
            {cols.map(s => { const [c, ex] = smode === 'teams' ? teamCell(r, s) : [insState(r, s), ''];
              return <td key={s.key} className={s.s === 1 ? 'wb' : undefined}><HCell c={c} dim={hl && c !== hl} label={r.n + ', ' + insStepL(s) + ex}
                on={smode === 'teams' ? () => toPeople({ k: 'notdone', key: s.key }, { q: r.n }) : () => open({ k: 'learner', id: r.id, at: s.key })} /></td>; })}
          </tr>)}</tbody>
        </table>
      </div>
      <div className="hlg">{['D', 'P', 'O', '-', 'L'].map(c => <span key={c} className="row nw" style={{ gap: 6 }}><span className={'hc ' + INS_HS[c][0]} aria-hidden="true"><HGlyph c={c} /></span>{INS_HS[c][1]}</span>)}</div>
    </section>}
    <p className="me">Done: the step is verified or every check is done. Partial: some checks, a video started, or time on the step. Opened: viewed only. A cell opens that learner's activity at that step; % Done opens who has not finished it.</p>
  </div>;
}

/* ---------- Time: where does time go? ---------- */
function InsTime({ m, f, setF, clear, filtered, open, toPeople, load, err }) {
  const { ph } = useC();
  const wk = insWk(f.week), sf = f.surface === 'All Surfaces' ? null : f.surface;
  const all = m.ppl.flatMap(p => p.time.map(z => ({ ...z, p })));
  const R = all.filter(z => m.inR(z.d) && (wk === null || z.w === wk) && (!sf || z.sf === sf));
  const days = []; for (let d = Math.max(8, m.from); d <= m.to; d++) days.push(d);
  const per = d => insSum(R.filter(z => z.d === d).map(z => z.min));
  const learnersOf = zs => { const by = {}; zs.forEach(z => { by[z.p.id] = (by[z.p.id] || 0) + z.min; }); return Object.values(by); };
  const stepRows = !sf || sf === 'Step' ? INS_OPENW.filter(w => wk === null || w.n === wk).flatMap(w => w.steps).map(s => { const zs = R.filter(z => z.key === s.key && z.sf === 'Step'), per = learnersOf(zs);
    return { s, n: per.length, med: insMed(per), tot: insSum(per), max: Math.max(0, ...per), never: m.ppl.filter(p => insState(p, s) === '-').length }; }).sort((a, b) => b.tot - a.tot) : [];
  const surfRows = INS_SURF.filter(x => !sf || x === sf).map(x => { const zs = R.filter(z => z.sf === x), per = learnersOf(zs); return { x, n: per.length, med: insMed(per), tot: insSum(per), watch: insSum(zs.map(z => z.watch)) }; }).sort((a, b) => b.tot - a.tot);
  const stepD = s => open({ k: 'list', what: 'step', key: s.key, wk, range: m.range });
  const surfD = x => open({ k: 'list', what: 'surface', sf: x, wk, range: m.range });
  let body = null;
  if (load || err) body = null;
  else if (!all.length) body = <InsEmpty ic="usage" t={'Time starts showing once learners use the LMS after ' + INS_SHIP_S + '.'} />;
  else if (!R.length) body = filtered ? insNoMatch(clear) : <InsEmpty ic="usage" t="No active time in this range." />;
  return <div className="col">
    <div className="row"><Sel label="Week" v={f.week} on={v => setF({ week: v })} opts={INS_WEEK_OPTS} /><Sel label="Surface" v={f.surface} on={v => setF({ surface: v })} opts={['All Surfaces', ...INS_SURF]} /></div>
    {body || <>
      {err ? <div className="cd"><ErrBox /></div> : load ? <Skel n={4} /> : <Card t="Active Minutes By Day" sub={'Program days, Central time' + (m.from < 8 ? '. Days before ' + insDayM(8) + ' were not tracked.' : '')}>
        <InsBars days={days} label="Active minutes by day" series={[{ l: 'Active Minutes', c: 'var(--for)', unit: 'min', v: per }]} onDay={d => open({ k: 'list', what: 'day', d, wk, sf })} /></Card>}
      {!load && !err && !stepRows.length ? insNoMatch(clear) : <Table title="Time Per Step" rows={stepRows} onRow={r => stepD(r.s)} cols={insCols([
        { k: 's', l: 'Step', w: 'minmax(220px,2fr)', sv: r => r.s.w * 100 + r.s.s, r: r => <Two a={r.s.t} b={insStepL(r.s)} /> },
        { k: 'n', l: 'Learners', w: '84px', r: r => <NumLk v={r.n} title="Opens People: who spent time on it" on={() => toPeople({ k: 'timeon', key: r.s.key })} /> },
        { k: 'med', l: 'Median Time', w: '104px', r: r => <NumLk v={insDur(r.med)} on={() => stepD(r.s)} /> },
        { k: 'tot', l: 'Total Time', w: '104px', r: r => <NumLk v={insDur(r.tot)} on={() => stepD(r.s)} /> },
        { k: 'max', l: 'Longest', w: '92px', hide: 'lap', r: r => <NumLk v={insDur(r.max)} on={() => stepD(r.s)} /> },
        { k: 'never', l: 'Never Opened', w: '112px', r: r => <NumLk v={r.never} title="Opens People: who never opened it" on={() => toPeople({ k: 'never', key: r.s.key })} /> }], ph)} />}
      <Table title="By Surface" rows={surfRows} onRow={r => surfD(r.x)} cols={[
        { k: 'x', l: 'Surface', w: 'minmax(160px,1.6fr)', r: r => <span className="w5">{r.x}</span> },
        { k: 'n', l: 'Learners', w: '84px', r: r => <NumLk v={r.n} title="Opens People: who spent time here" on={() => toPeople({ k: 'surface', sf: r.x })} /> },
        { k: 'med', l: 'Median Time', w: '104px', r: r => <NumLk v={insDur(r.med)} on={() => surfD(r.x)} /> },
        { k: 'tot', l: 'Total Time', w: '190px', r: r => <span className="col" style={{ gap: 0 }}><NumLk v={insDur(r.tot)} on={() => surfD(r.x)} />{r.watch > 0 && <span className="me">of which watching <NumLk v={insDur(r.watch)} on={() => surfD(r.x)} /></span>}</span> }]} />
    </>}
    <p className="me">Time counts only while the page is open, in focus and in use. Idle time after 90 seconds is not counted.</p>
  </div>;
}

/* ---------- People: who is engaged, who is quiet? ---------- */
const insPf = pf => !pf ? null : pf.k === 'active' ? 'Active This Week' : pf.k === 'notdone' ? 'Not Finished: ' + insStepL(insStepOf(pf.key)) : pf.k === 'timeon' ? 'Time On ' + insStepL(insStepOf(pf.key)) : pf.k === 'never' ? 'Never Opened ' + insStepL(insStepOf(pf.key)) : pf.k === 'surface' ? 'Time On ' + pf.sf : null;
const insPfOk = (pf, p, m) => !pf ? true : pf.k === 'active' ? p.act7 : pf.k === 'quiet' ? p.quiet : pf.k === 'attention' ? p.attn
  : pf.k === 'notdone' ? insState(p, insStepOf(pf.key)) !== 'D' : pf.k === 'timeon' ? p.time.some(z => z.key === pf.key && z.sf === 'Step' && m.inR(z.d)) : pf.k === 'never' ? insState(p, insStepOf(pf.key)) === '-' : pf.k === 'surface' ? p.time.some(z => z.sf === pf.sf && m.inR(z.d)) : true;
function InsPeople({ m, f, setF, clear, open, load, err }) {
  const { ph } = useC();
  const teamOpts = ['All Teams', ...new Set(m.ppl.map(p => p.team))];
  const base = m.ppl.filter(p => insFind(p, f.q) && (f.team === 'All Teams' || p.team === f.team));
  const rows = base.filter(p => insPfOk(f.pf, p, m)).sort((a, b) => a.lastT - b.lastT);
  const chip = (k, l) => { const on = f.pf && f.pf.k === k, n = base.filter(p => insPfOk({ k }, p, m)).length;
    return <button key={k} type="button" className={'ch' + (on ? ' on' : '')} aria-pressed={on} onClick={() => setF({ pf: on ? null : { k } })}>{l}{!load && !err && <span className="tn" data-number="">{n}</span>}</button>; };
  const other = insPf(f.pf);
  const L = (p, kinds) => open({ k: 'learner', id: p.id, kinds });
  return <div className="col">
    <div className="row"><Find v={f.q} on={v => setF({ q: v })} ph="Find a learner" /><Sel label="Team" v={f.team} on={v => setF({ team: v })} opts={teamOpts} />
      <div className="chs" role="group" aria-label="Show">{chip('quiet', 'Quiet')}{chip('attention', 'Needs Attention')}{other && <button type="button" className="ch on" aria-label={'Remove the filter ' + other} onClick={() => setF({ pf: null })}>{other}<I n="x" s={12} /></button>}</div></div>
    {load || err ? <Table rows={[]} cols={[{ k: 'n', l: 'Learner' }, { k: 'a', l: 'Last Active' }, { k: 'b', l: 'Time In Range' }, { k: 'c', l: 'Videos' }, { k: 'd', l: 'Steps Done' }]} />
      : !m.ppl.length ? <InsEmpty ic="learners" t="No learners in this cohort yet." /> : !rows.length ? insNoMatch(clear)
      : <Table rows={rows} onRow={p => L(p)} cols={insCols([
        { k: 'n', l: 'Learner', w: 'minmax(200px,1.6fr)', r: insTwoP },
        { k: 'lastT', l: 'Last Active', w: '140px', r: p => insLast(p.lastT) },
        { k: 'tIn', l: 'Time In Range', w: '104px', r: p => <NumLk v={insDur(p.tIn)} on={() => L(p, ['Time'])} /> },
        { k: 'tTot', l: 'Time Total', w: '92px', hide: 'lap', r: p => <NumLk v={insDur(p.tTot)} on={() => L(p, ['Time'])} /> },
        { k: 'vFin', l: 'Videos', w: '124px', r: p => <NumLk v={p.vFin + ' of ' + p.vN + ' finished'} on={() => L(p, ['Watching'])} /> },
        { k: 'done', l: 'Steps Done', w: '92px', r: p => <NumLk v={p.done + ' of ' + INS_STEP_N} on={() => L(p, ['Steps'])} /> },
        { k: 'nClk', l: 'Clicked', w: '84px', hide: 'lap', r: p => <NumLk v={p.nClk + ' of ' + INS_TGT_OPEN.length} on={() => L(p, ['Clicks'])} /> }], ph)} />}
    <p className="me">Quiet: no activity in 7 days. Needs Attention: watched under 25 percent of the open weeks' videos, on average. Time Total counts from <Stamp v={INS_SHIP_S} />.</p>
  </div>;
}

/* ---------- Never Clicked: what does nobody use? ---------- */
function InsClicks({ m, f, setF, clear, open, load, err }) {
  const { ph } = useC();
  const wk = insWk(f.week);
  const rows = INS_TGT_OPEN.filter(g => (f.kind === 'All Kinds' || g.kind === f.kind) && (wk === null || g.w === wk)).map(g => { const ts = m.ppl.map(p => p.clk[g.id]).filter(Boolean);
    return { g, by: ts.length, never: m.N - ts.length, first: ts.length ? Math.min(...ts) : 0, last: ts.length ? Math.max(...ts) : 0 }; }).sort((a, b) => a.by - b.by);
  const any = m.ppl.some(p => Object.keys(p.clk).length);
  const D = (g, st) => open({ k: 'thing', id: g.id, st });
  return <div className="col">
    <div className="row"><Sel label="Kind" v={f.kind} on={v => setF({ kind: v })} opts={INS_KINDS} /><Sel label="Week" v={f.week} on={v => setF({ week: v })} opts={INS_WEEK_OPTS} /></div>
    {!load && !err && !any ? <InsEmpty ic="eye" t={'Clicks show here once learners use the course after ' + INS_SHIP_S + '.'} /> : !load && !err && !rows.length ? insNoMatch(clear)
      : <Table rows={rows} onRow={r => D(r.g, 'All')} cols={insCols([
        { k: 'g', l: 'Thing', w: 'minmax(220px,2fr)', sv: r => r.g.label, r: r => <Two a={r.g.label} b={r.g.where} /> },
        { k: 'kind', l: 'Kind', w: '104px', sv: r => r.g.kind, r: r => <span className="s2">{r.g.kind}</span> },
        { k: 'by', l: 'Clicked By', w: '100px', r: r => <NumLk v={r.by + ' of ' + m.N} title="Opens who clicked it" on={() => D(r.g, 'Clicked')} /> },
        { k: 'never', l: 'Never Clicked', w: '112px', r: r => <NumLk v={r.never} title="Opens who never clicked it" on={() => D(r.g, 'Never')} /> },
        { k: 'first', l: 'First Clicked', w: '140px', hide: 'lap', r: r => insLast(r.first) },
        { k: 'last', l: 'Last Clicked', w: '140px', hide: 'lap', r: r => insLast(r.last) }], ph)} />}
    <p className="me">Counts start <Stamp v={INS_SHIP_S} />. Downloads and join clicks are counted on the server, the rest in the browser. Only things in open weeks are listed.</p>
  </div>;
}

/* ---------- Usage: who comes back? ---------- */
function InsUsage({ m, f, setF, clear, filtered, open, load, err }) {
  const { ph } = useC();
  const teamOpts = ['All Teams', ...new Set(m.ppl.map(p => p.team))];
  const P = m.ppl.filter(p => insFind(p, f.q) && (f.team === 'All Teams' || p.team === f.team));
  const rows = [...P].sort((a, b) => a.si - b.si || a.lastSign - b.lastSign);
  const days = []; for (let d = Math.max(0, m.from); d <= m.to; d++) days.push(d);
  const u = (d, k) => insSum(P.map(p => (p.use[d] || {})[k] || 0));
  const none = !insSum(m.ppl.map(p => p.si + p.lp + p.sj + p.sg));
  const L = p => open({ k: 'learner', id: p.id });
  return <div className="col">
    <div className="row"><Find v={f.q} on={v => setF({ q: v })} ph="Find a learner" /><Sel label="Team" v={f.team} on={v => setF({ team: v })} opts={teamOpts} /></div>
    {!load && !err && none ? <InsEmpty ic="usage" t="No usage in this range." /> : !load && !err && !rows.length ? insNoMatch(clear) : <>
      {err ? <div className="cd"><ErrBox /></div> : load ? <Skel n={4} /> : <Card t="Sign-Ins And Lesson Plays By Day" sub="Program days, Central time">
        <span className="row" style={{ gap: 14 }}><span className="lg"><i style={{ background: 'var(--for)' }} />Sign-Ins</span><span className="lg"><i style={{ background: 'var(--info)' }} />Lesson Plays</span></span>
        <InsBars days={days} label="Sign-ins and lesson plays by day" series={[{ l: 'Sign-Ins', c: 'var(--for)', unit: 'sign-ins', v: d => u(d, 'si') }, { l: 'Lesson Plays', c: 'var(--info)', unit: 'lesson plays', v: d => u(d, 'lp') }]} onDay={d => open({ k: 'list', what: 'usage', d })} /></Card>}
      <Table rows={rows} onRow={L} cols={insCols([
        { k: 'n', l: 'Learner', w: 'minmax(190px,1.5fr)', r: p => <span className="w5 el">{p.n}{p.test && <> <Pill v="Test" tone="" /></>}</span> },
        { k: 'team', l: 'Team', w: 'minmax(130px,1fr)', hide: 'lap', r: p => <span className="el s2">{p.team}</span> },
        { k: 'si', l: 'Sign-Ins', w: '72px', r: p => <NumLk v={p.si} on={() => L(p)} /> },
        { k: 'sj', l: 'Session Joins', w: '96px', r: p => <NumLk v={p.sj} on={() => open({ k: 'learner', id: p.id, kinds: ['Clicks'] })} /> },
        { k: 'sg', l: 'Skill Guide Opens', w: '120px', hide: 'lap', r: p => <NumLk v={p.sg} on={() => L(p)} /> },
        { k: 'lp', l: 'Lesson Plays', w: '92px', r: p => <NumLk v={p.lp} on={() => open({ k: 'learner', id: p.id, kinds: ['Watching'] })} /> },
        { k: 'lastSign', l: 'Last Sign-In', w: '140px', r: p => insLast(p.lastSign) }], ph)} />
    </>}
    <p className="me">Lesson Plays are counted from <Stamp v={INS_SHIP_S} />. Sign-ins, joins and skill guide opens are counted for the whole cohort.</p>
  </div>;
}

/* ---------- the drawer: a learner's timeline, or the list behind a number ---------- */
function InsDrawer({ m, stack, push, back, close }) {
  const { ph } = useC();
  const top = stack[stack.length - 1], prev = stack.length > 1 ? stack[stack.length - 2] : null;
  const ppl = m.ppl.length ? m.ppl : insModel(true, m.range, false).ppl;
  const who = id => ppl.find(p => p.id === id) || INS_PPL.find(p => p.id === id);
  const toL = (p, kinds) => push({ k: 'learner', id: p.id, kinds });
  const titleOf = o => o.k === 'learner' ? who(o.id).n : o.k === 'video' ? INS_VIDS.find(v => v.id === o.id).t : o.k === 'thing' ? INS_TARGETS.find(g => g.id === o.id).label : o.what === 'day' || o.what === 'usage' ? insDayS(o.d) : o.what === 'step' ? insStepOf(o.key).t : o.sf;
  const backBtn = prev && <Btn k="q" ic="back" style={{ alignSelf: 'flex-start', marginLeft: -10 }} onClick={back}>{titleOf(prev)}</Btn>;
  const [st, setSt] = useState(top.st || 'All');
  if (top.k === 'learner') { const p = who(top.id);
    return <Drawer title={p.n} description={p.team + ' · ' + COH.n} leading={<span className="av">{ini(p.n)}</span>} width={520} onClose={close}>{backBtn}<InsLearner p={p} at={top.at} kinds0={top.kinds} range={m.range} /></Drawer>; }
  let desc = '', opts = null, rows = [], cols = [];
  if (top.k === 'video') { const v = INS_VIDS.find(x => x.id === top.id);
    desc = insWhere(v) + ' · ' + insMs(v.len);
    opts = [['All', 'All'], ['Started', 'Started'], ['Finished', 'Finished'], ['Not Started', 'Not Started']];
    rows = ppl.map(p => ({ p, r: p.vids.find(r => r.v === v) })).filter(x => x.r && (st === 'All' || (st === 'Started' ? x.r.pct > 0 : x.r.st === st))).sort((a, b) => a.r.pct - b.r.pct);
    cols = [{ k: 'n', l: 'Learner', w: 'minmax(170px,1.6fr)', sv: x => x.p.n, r: x => insTwoP(x.p) },
      { k: 'w', l: 'Watched', w: '128px', sv: x => x.r.pct, r: x => <span className="row nw" style={{ gap: 8, width: '100%' }}><PBar v={x.r.pct} max={100} /><NumLk v={x.r.pct + '%'} on={() => toL(x.p, ['Watching'])} /></span> },
      { k: 'far', l: 'Furthest Point', w: '104px', hide: 'ph', sv: x => x.r.far, r: x => <span className="tn">{x.r.far ? insMs(x.r.far) : 'None'}</span> },
      { k: 'vis', l: 'Visits', w: '56px', sv: x => x.r.visits, r: x => <NumLk v={x.r.visits} on={() => toL(x.p, ['Watching'])} /> },
      { k: 'last', l: 'Last Watched', w: '140px', hide: 'ph', sv: x => x.r.last, r: x => insLast(x.r.last) },
      { k: 'st', l: 'Status', w: '104px', sv: x => x.r.pct, r: x => <Pill v={x.r.st} tone={x.r.st === 'Finished' ? 'ok' : x.r.st === 'Partial' ? 'info' : ''} /> }];
  } else if (top.k === 'thing') { const g = INS_TARGETS.find(x => x.id === top.id);
    desc = g.where + ' · ' + g.kind;
    opts = [['All', 'All'], ['Clicked', 'Clicked'], ['Never', 'Never']];
    rows = ppl.map(p => ({ p, c: p.clk[g.id] })).filter(x => st === 'All' || (st === 'Clicked') === !!x.c).sort((a, b) => b.p.lastT - a.p.lastT);
    cols = [{ k: 'n', l: 'Learner', w: 'minmax(170px,1.6fr)', sv: x => x.p.n, r: x => insTwoP(x.p) },
      { k: 'last', l: 'Last Active', w: '150px', sv: x => x.p.lastT, r: x => insLast(x.p.lastT) },
      { k: 'st', l: 'Status', w: '96px', sv: x => x.c ? 1 : 0, r: x => x.c ? <Pill v="Clicked" tone="ok" /> : <Pill v="Never" tone="" /> }];
  } else { /* the minutes or the counts behind a bar or a time figure */
    const [from, to] = insRange(top.range || m.range), inR = d => top.what === 'day' || top.what === 'usage' ? d === top.d : d >= from && d <= to;
    if (top.what === 'usage') {
      desc = 'Sign-ins and lesson plays, a program day in Central time';
      rows = ppl.map(p => ({ p, si: (p.use[top.d] || {}).si || 0, lp: (p.use[top.d] || {}).lp || 0 })).filter(x => x.si || x.lp).sort((a, b) => b.si - a.si || b.lp - a.lp);
      cols = [{ k: 'n', l: 'Learner', w: 'minmax(170px,1.6fr)', sv: x => x.p.n, r: x => insTwoP(x.p) }, { k: 'si', l: 'Sign-Ins', w: '80px', sv: x => x.si, r: x => <NumLk v={x.si} on={() => toL(x.p)} /> }, { k: 'lp', l: 'Lesson Plays', w: '100px', sv: x => x.lp, r: x => <NumLk v={x.lp} on={() => toL(x.p, ['Watching'])} /> }];
    } else {
      const ok = z => inR(z.d) && (top.wk === null || top.wk === undefined || z.w === top.wk) && (top.what === 'step' ? z.key === top.key && z.sf === 'Step' : top.what === 'surface' ? z.sf === top.sf : !top.sf || z.sf === top.sf);
      desc = top.what === 'day' ? 'Active minutes, a program day in Central time' : top.what === 'step' ? insStepL(insStepOf(top.key)) + ' · ' + (top.range || m.range) : 'Surface · ' + (top.range || m.range);
      rows = ppl.map(p => { const zs = p.time.filter(ok); return { p, min: insSum(zs.map(z => z.min)), watch: insSum(zs.map(z => z.watch)) }; }).filter(x => x.min).sort((a, b) => b.min - a.min);
      cols = [{ k: 'n', l: 'Learner', w: 'minmax(170px,1.6fr)', sv: x => x.p.n, r: x => insTwoP(x.p) }, { k: 'min', l: 'Active Time', w: '104px', sv: x => x.min, r: x => <NumLk v={insDur(x.min)} on={() => toL(x.p, ['Time'])} /> }, { k: 'watch', l: 'Of Which Watching', w: '136px', hide: 'ph', sv: x => x.watch, r: x => x.watch ? <NumLk v={insDur(x.watch)} on={() => toL(x.p, ['Watching'])} /> : 'None' }];
    }
  }
  return <Drawer title={titleOf(top)} description={desc} width={top.k === 'video' ? 880 : 720} onClose={close}>
    {backBtn}
    {opts && <InsSeg label="Status" v={st} on={setSt} opts={opts} />}
    {rows.length ? <Table rows={rows} onRow={x => toL(x.p, top.k === 'video' ? ['Watching'] : top.k === 'thing' ? ['Clicks'] : undefined)} cols={insCols(cols, ph)} /> : <InsEmpty ic="search" t={opts && st !== 'All' ? 'Nothing matches these filters.' : 'No one yet.'} clear={opts && st !== 'All' ? () => setSt('All') : undefined} />}
  </Drawer>;
}

/* one person's activity, newest first, grouped by program day. The same component is the person page's Learning Activity tab. */
const INS_CHIPS = { Watching: ['watch', 'finish'], Clicks: ['click', 'join'], Steps: ['open', 'check', 'turn'], Time: ['time'] };
function InsLearner({ p, at, kinds0, range }) {
  const { ds } = useC();
  const [kinds, setKinds] = useState(kinds0 || []), [wk, setWk] = useState('All Weeks'), [n, setN] = useState(100);
  const body = useRef(null);
  const w = insWk(wk), empty = ds === 'empty' || !p.tl.length;
  const all = (empty ? [] : p.tl).filter(x => (!kinds.length || kinds.some(k => INS_CHIPS[k].includes(x.kind))) && (w === null || x.w === w)).sort((a, b) => b.t - a.t || b.seq - a.seq);
  const shown = all.slice(0, n), groups = [];
  shown.forEach(x => { const d = Math.floor((x.t + 60) / 1440), g = groups[groups.length - 1]; if (g && g.d === d) g.items.push(x); else groups.push({ d, items: [x] }); });
  useEffect(() => { if (!at || !body.current) return; const el = body.current.querySelector('[data-step="' + at + '"]'); if (el) el.scrollIntoView({ block: 'center' }); }, []);
  const step = at && insStepOf(at), stateAt = step && INS_HS[insState(p, step)][1];
  const vN = p.vids.length, fin = p.vids.filter(r => r.pct >= 90).length;
  const [from, to] = insRange(range), tIn = insSum(p.time.filter(z => z.d >= from && z.d <= to).map(z => z.min));
  const toggle = k => setKinds(kinds.includes(k) ? kinds.filter(x => x !== k) : [...kinds, k]);
  return <div className="col" ref={body}>
    <span className="me">Last Active {p.lastT && !empty ? <Stamp v={insStamp(p.lastT)} /> : 'Never'}{p.test ? ' · Test account, hidden unless Show Test Accounts is on' : ''}</span>
    <LFacts items={[['Time In Range', <span data-number="">{insDur(empty ? 0 : tIn)}</span>, () => setKinds(['Time'])], ['Videos Finished', <span data-number="">{(empty ? 0 : fin) + ' of ' + vN}</span>, () => setKinds(['Watching'])], ['Steps Done', <span data-number="">{(empty ? 0 : p.done) + ' of ' + INS_STEP_N}</span>, () => setKinds(['Steps'])]]} />
    {step && <div className="note row nw" style={{ gap: 10 }}><span className={'hc ' + INS_HS[insState(p, step)][0]} aria-hidden="true"><HGlyph c={insState(p, step)} /></span><span><b>{insStepL(step)}: {stateAt}.</b> {all.some(x => x.key === at) ? 'Its items are marked below.' : 'Nothing is recorded on this step yet.'}</span></div>}
    <div className="row"><div className="chs" role="group" aria-label="Kind">{Object.keys(INS_CHIPS).map(k => <button key={k} type="button" className={'ch' + (kinds.includes(k) ? ' on' : '')} aria-pressed={kinds.includes(k)} onClick={() => toggle(k)}>{k}</button>)}</div>
      <Sel label="Week" v={wk} on={setWk} opts={INS_WEEK_OPTS} /></div>
    {ds === 'loading' ? <Skel n={6} /> : empty ? <InsEmpty ic="audit" t="No activity yet. Nothing has been recorded for this person." />
      : !all.length ? <InsEmpty ic="search" t="Nothing matches these filters." clear={() => { setKinds([]); setWk('All Weeks'); }} />
      : <div className="col" style={{ gap: 18 }}>{groups.map(g => <div key={g.d} className="tld"><span className="tlh">{insDayL(g.d)}</span>
        <div><Timeline items={g.items.map(x => ({ key: x.seq, step: x.key, hit: at && x.key === at, when: insStamp(x.t), text: <>{x.text}{x.extra && <span className="me"> · {x.extra}</span>}</> }))} /></div></div>)}</div>}
    {all.length > n && <Btn onClick={() => setN(n + 100)} style={{ alignSelf: 'flex-start' }}>Load Older</Btn>}
    {!empty && p.predates && <p className="me">Activity before <Stamp v={INS_SHIP_S} /> is not recorded. Progress and turn-ins still show.</p>}
  </div>;
}
