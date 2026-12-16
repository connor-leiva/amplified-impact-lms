import { test, expect, type Browser, type Page } from '@playwright/test';
import { APP_BASE } from '../../lib/prepare';
import { expectAccessible } from '../../lib/a11y';
// `compliance/` can't resolve `@ai/core`, so these are relative.
import { courseFor, courseSessions } from '../../../packages/core/src/course';
import { planContentV2 } from '../../../packages/core/seed/content-v2';
import { planCopyV1 } from '../../../packages/core/seed/copy-v1';
import { seedProduction } from '../../../packages/core/seed/curriculum';
import { planReleaseV1 } from '../../../packages/core/seed/release-plan-v1';

// D-299: the learner's shell, in the both-flags-on fixture build (`pnpm e2e:v3`, dist-fixture-v3), holds WCAG 2.1 AA
// with the MODERATE rules too (`includeModerate`, scoped to the shell), at 1280 and 390; the page under it, the gate's
// usual serious-or-critical check. In this project, not `a11y-public-pages.spec.ts`'s,
// because only this build draws the v3 shell (`#sh-app`) that every learner sees. The course's learner, set up as
// `lms-v3-dark.spec.ts` sets them up: the fixture has no API, so `/api/course` answers from the seed.
//
// The account button (WCAG 2.5.3, Label in Name): its accessible name starts with the name and role it shows, so a
// voice-control user who says what they see ("click Jamie Ortiz") reaches it.

const NOW = '2026-11-25T11:00:00-07:00';
const seeded = planContentV2(planCopyV1(planReleaseV1(seedProduction({ owner: { name: 'Connor Leiva', email: 'connor@amplifiedimpact.io' } })).db).db).db;
const course = {
  open: true,
  preview: false,
  prelaunch: true,
  course: courseFor(seeded, Date.parse(NOW), { open: true, preview: true }),
  sessions: courseSessions(seeded),
  copy: Object.fromEntries((seeded.copy ?? []).filter((c) => c.audience === 'learner').map((c) => [c.key, c.value])),
};

async function visit(browser: Browser, path: string, width: number): Promise<{ page: Page; close: () => Promise<void> }> {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'America/Denver', locale: 'en-US', reducedMotion: 'reduce' });
  await ctx.route('**/api/course', (r) => r.fulfill({ json: course }));
  await ctx.route('**/api/offer', (r) => r.fulfill({ json: { carts: [] } }));
  const page = await ctx.newPage();
  await page.goto(`${APP_BASE}${path}${path.includes('?') ? '&' : '?'}as=owner&now=${encodeURIComponent(NOW)}`);
  await page.waitForSelector('body[data-app-ready="true"]');
  return { page, close: () => ctx.close() };
}

test.describe('the learner’s v3 shell: WCAG 2.1 AA with moderate rules (D-299)', () => {
  for (const width of [1280, 390] as const) {
    test(`/learn at ${width}`, async ({ browser }) => {
      const { page, close } = await visit(browser, '/learn', width);
      await expect(page.locator('#sh-app')).toHaveCount(1);
      // The whole page, at the gate's level: zero serious or critical.
      await expectAccessible(page);
      // The shell every learner page shares (the sidebar and the top bar), with the moderate rules as well. The page
      // inside it is today's Home, whose cards' names leave out their outcome line (15 label-in-name hits, axe's
      // experimental rule): recorded in the PR for a decision, not changed here.
      await expectAccessible(page, { includeModerate: true, include: ['aside[aria-label="Primary"]', '#sh-app header'] });
      await close();
    });
  }

  // The page the audit found with no h1 (a week with no stack card): it has one now, hidden from sight.
  for (const width of [1280, 390] as const) {
    test(`/learn/week/0/stack at ${width}: one h1, and the moderate rules pass`, async ({ browser }) => {
      const { page, close } = await visit(browser, '/learn/week/0/stack', width);
      await expect(page.locator('h1')).toHaveCount(1);
      await expectAccessible(page, { includeModerate: true });
      await close();
    });
  }

  test('the account button’s name starts with the words it shows (WCAG 2.5.3)', async ({ browser }) => {
    const { page, close } = await visit(browser, '/learn', 1280);
    const button = page.locator('.sh-acct');
    const shown = (await button.locator('.sh-name, .sh-role').allInnerTexts()).map((s) => s.trim()).filter(Boolean);
    expect(shown.length).toBeGreaterThan(0);
    // Named by its own words plus a hidden ", your account", so there is no aria-label to drift from them.
    expect(await button.getAttribute('aria-label')).toBeNull();
    const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await expect(button).toHaveAccessibleName(new RegExp(`^${shown.map(esc).join('[\\s,]+')}[\\s,]+your account$`));
    // And the existing way in still works: a substring of the name, as other specs ask for it.
    await page.getByRole('button', { name: 'Your account' }).click();
    await expect(page.getByRole('menuitem', { name: 'Account' })).toBeVisible();
    await close();
  });
});
