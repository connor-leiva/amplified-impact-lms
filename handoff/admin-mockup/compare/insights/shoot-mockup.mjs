// Cohort › Insights, the handoff mockup (dist/index.html) at 1280 and 390, device scale 2, America/Denver.
// A page is its whole frame; a drawer is the frame at the page top with the drawer open.
// From the repo root, with the mockup built (python3 build_admin.py && node build.mjs) and its fonts/ beside dist/index.html:
//   node handoff/admin-mockup/compare/insights/shoot-mockup.mjs handoff/admin-mockup/dist/index.html handoff/admin-mockup/compare/insights [name filter]
// CHROME=/path/to/chrome picks a browser; otherwise Playwright's own Chromium.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const [, , DIST0, OUT, ONLY] = process.argv;
const DIST = resolve(DIST0);
mkdirSync(OUT, { recursive: true });

const VIEWS = [['videos', 'n:ins-videos'], ['steps', 'n:ins-steps'], ['time', 'n:ins-time'], ['people', 'n:ins-people'], ['never-clicked', 'n:ins-clicks'], ['usage', 'n:ins-usage']];
const first = (w) => (w < 768 ? '.main .pc' : '.main .tr.ck');
const SHOTS = [
  ...VIEWS.map(([v, s]) => ({ name: `insights-${v}`, screen: s })),
  { name: 'insights-videos-by-learner', screen: 'n:ins-videos-learner' },
  { name: 'insights-steps-teams', screen: 'n:ins-steps-teams' },
  ...VIEWS.map(([v, s]) => ({ name: `insights-${v}-empty`, screen: s, state: 'empty' })),
  ...VIEWS.map(([v, s]) => ({ name: `insights-${v}-loading`, screen: s, state: 'loading' })),
  ...VIEWS.map(([v, s]) => ({ name: `insights-${v}-no-results`, screen: s, state: 'nomatch' })),
  { name: 'insights-videos-drawer', screen: 'n:ins-videos', drawer: true, act: async (p, w) => p.locator(first(w)).first().click() },
  { name: 'insights-steps-drawer', screen: 'n:ins-steps', drawer: true, act: async (p) => p.locator('button.hc[aria-label^="Riley Chen (made up), Week 1, Step 7"]').click() },
  { name: 'insights-time-drawer', screen: 'n:ins-time', drawer: true, act: async (p, w) => p.locator(first(w)).first().click() },
  { name: 'insights-people-drawer', screen: 'n:ins-timeline', drawer: true },
  { name: 'insights-never-clicked-drawer', screen: 'n:ins-clicks', drawer: true, act: async (p, w) => p.locator('.main button.nl', { hasText: /^[0-9]+$/ }).first().click() },
  { name: 'insights-usage-drawer', screen: 'n:ins-usage', drawer: true, act: async (p) => p.locator('.main .cbg').last().click() },
  { name: 'insights-people-drawer-empty', screen: 'n:ins-people', drawer: true, act: async (p, w) => p.locator(w < 768 ? '.main .pc' : '.main .tr.ck', { hasText: 'Quinn Harlow' }).first().click() },
];

const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const errors = [];
for (const width of [1280, 390]) {
  const base = { width: width + 64, height: width < 768 ? 900 : 1000 };
  const ctx = await b.newContext({ viewport: base, deviceScaleFactor: 2, timezoneId: 'America/Denver', locale: 'en-US' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${width}: ${e}`));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`${width}: ${m.text()}`); });
  await p.goto('file://' + DIST);
  await p.waitForSelector('.ax');
  await p.evaluate(() => document.fonts.ready);
  await p.click(`.mk .sg button:text-is("${width}")`);
  for (const s of SHOTS) {
    if (ONLY && !s.name.includes(ONLY)) continue;
    await p.setViewportSize(base);
    await p.evaluate(() => { const st = document.getElementById('shoot'); if (st) st.remove(); });
    await p.selectOption('select[aria-label="Data state"]', 'default');
    await p.selectOption('select[aria-label="Screen"]', 'overview');
    await p.selectOption('select[aria-label="Screen"]', s.screen);
    if (s.state) await p.selectOption('select[aria-label="Data state"]', s.state);
    await p.waitForTimeout(250);
    if (s.act) await s.act(p, width);
    await p.mouse.move(0, 0);
    await p.waitForTimeout(250);
    if (!s.drawer) {
      // the frame grows to the page's whole length
      const [need, top] = await p.evaluate(() => { const m = document.querySelector('.main'), ax = document.querySelector('.ax'), a = ax.getBoundingClientRect(); return [Math.ceil(m.scrollHeight + (m.getBoundingClientRect().top - a.top)) + 2, Math.ceil(a.top)]; });
      await p.setViewportSize({ width: base.width, height: top + need + 48 });
      await p.addStyleTag({ content: `.ax{height:${need}px!important}` }).then((h) => h.evaluate((el) => (el.id = 'shoot')));
      await p.waitForTimeout(200);
    }
    await (await p.$('.ax')).screenshot({ path: `${OUT}/${s.name}-${width}.png` });
    console.log('shot', s.name, width);
  }
  await ctx.close();
}
await b.close();
console.log(errors.length ? 'ERRORS\n' + errors.join('\n') : 'no page errors');
