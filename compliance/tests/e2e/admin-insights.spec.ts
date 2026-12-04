import { test, expect, type Page } from '@playwright/test';
import { APP_BASE, PARITY_NOW, PARITY_QUERY, PARITY_TZ } from '../../lib/admin-r2';
import { expectAccessible } from '../../lib/a11y';

/**
 * D-278 (Learner Insights, PR 1; SPEC-learner-insights.md § 14): Cohort › Insights on the mockup's own made-up roster
 * (the parity fixture, `parity-r2-insights.ts`). axe on every view and drawer at 1280 and 390 (zero serious or critical),
 * and the PR's acceptance: the roster rule leaves the test account out unless the switch is on, each number opens its
 * list, the heatmap's states are the fixture's, and every time prints MT / CT.
 */

const BASE = '/admin/cohort/dec26/insights';

async function open(page: Page, query = ''): Promise<void> {
  await page.clock.setFixedTime(new Date(PARITY_NOW));
  await page.goto(`${APP_BASE}${BASE}?${query ? `${query}&` : ''}${PARITY_QUERY}`);
  await page.locator('body[data-app-ready="true"]').waitFor();
  await page.locator('main').waitFor();
}

const VIEWS = ['', 'by=learner', 'view=steps', 'view=steps&rows=teams', 'view=time', 'view=people', 'view=clicks', 'view=usage'];

for (const width of [1280, 390]) {
  test.describe(`Cohort › Insights at ${width} (D-278) @console`, () => {
    test.use({ viewport: { width, height: 900 }, timezoneId: PARITY_TZ, locale: 'en-US' });

    for (const q of VIEWS) {
      test(`axe: ${q || 'view=videos'}`, async ({ page }) => {
        await open(page, q);
        await expectAccessible(page);
      });
    }

    test('axe: the video, learner and day drawers', async ({ page }) => {
      await open(page);
      await page.locator('main [title="Opens who started it"]').first().click();
      await expect(page.locator('[data-drawer="open"]')).toBeVisible();
      await expectAccessible(page);
      await page.keyboard.press('Escape');
      await open(page, 'view=steps');
      await page.locator('main').getByRole('button', { name: /^Tatum Reyes \(made up\), Week 0, Step 1: Done$/ }).click();
      await expect(page.getByRole('dialog', { name: 'Tatum Reyes (made up)' })).toBeVisible();
      await expect(page.getByRole('dialog').getByText('Week 0, Step 1: Done.')).toBeVisible();
      await expectAccessible(page);
      await page.keyboard.press('Escape');
      await open(page, 'view=usage');
      await page.locator('main').getByRole('button', { name: /^Mon, Dec 7: / }).click();
      await expect(page.getByRole('dialog', { name: 'Mon, Dec 7' })).toBeVisible();
      await expectAccessible(page);
    });
  });
}

test.describe('Cohort › Insights behaves as the spec says (D-278) @console', () => {
  test.use({ viewport: { width: 1280, height: 900 }, timezoneId: PARITY_TZ, locale: 'en-US' });

  test('the tiles count the roster and open what they count', async ({ page }) => {
    await open(page);
    const main = page.locator('main');
    await expect(main.getByRole('button', { name: /^Active This Week\s*6 of 9/ })).toBeVisible();
    await expect(main.getByRole('button', { name: /^Video Watched\s*42%/ })).toBeVisible();
    await expect(main.getByRole('button', { name: /^Quiet Learners\s*3/ })).toBeVisible();
    await main.getByRole('button', { name: /^Quiet Learners/ }).click();
    await expect(page).toHaveURL(/view=people/);
    await expect(main.getByRole('button', { name: /^Quiet/, pressed: true })).toBeVisible();
    await expect(main.getByRole('row')).toHaveCount(4);
  });

  test('Show Test Accounts is a switch, and the test account is left out until it is on', async ({ page }) => {
    await open(page, 'view=people');
    const main = page.locator('main');
    const sw = main.getByRole('switch', { name: 'Show Test Accounts' });
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect(main.getByText('Accelerator Test')).toHaveCount(0);
    await sw.check();
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await expect(main.getByText('Accelerator Test')).toBeVisible();
    await expect(main.getByRole('button', { name: /^Active This Week\s*7 of 10/ })).toBeVisible();
  });

  test('By Video opens least started first; a % Done opens who has not finished the step', async ({ page }) => {
    await open(page);
    const main = page.locator('main');
    await expect(main.getByRole('row').nth(1)).toContainText('Reading the Rubric');
    await expect(main.getByRole('row').nth(1)).toContainText('MT /');
    await open(page, 'view=steps');
    await main.locator('[title="33% done. Opens who has not finished Week 0, Step 8"]').click();
    await expect(page).toHaveURL(/view=people/);
    await expect(main.getByRole('button', { name: 'Remove the filter Not Finished: Week 0, Step 8' })).toBeVisible();
    await expect(main.getByRole('row')).toHaveCount(7);
  });

  test('the heatmap draws the fixture’s states, each with its word', async ({ page }) => {
    await open(page, 'view=steps');
    const main = page.locator('main');
    await expect(main.getByRole('button', { name: 'Quinn Harlow (made up), Week 0, Step 1: Not Started' })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Emery Vance (made up), Week 0, Step 2: Partial' })).toBeVisible();
    await expect(main.getByRole('img', { name: 'Riley Chen (made up), Week 3, Step 1: Locked' })).toBeVisible();
    // D-280: Opened, once page views are recorded (the mockup's "O" cells).
    await expect(main.getByRole('button', { name: 'Emery Vance (made up), Week 0, Step 3: Opened' })).toBeVisible();
  });

  test('Never Clicked lists the registry least used first, and its numbers open who did and who never did (D-280)', async ({ page }) => {
    await open(page, 'view=clicks');
    const main = page.locator('main');
    for (const head of ['Thing', 'Kind', 'Clicked By', 'Never Clicked']) await expect(main.getByRole('columnheader', { name: head })).toBeVisible();
    await expect(main.getByText('LMS Tour', { exact: true })).toBeVisible();
    const by = main.locator('[title="Opens who clicked it"]');
    const counts = (await by.allInnerTexts()).map((t) => Number(t.split(' of ')[0]));
    expect(counts.length).toBeGreaterThan(0);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    await main.locator('[title="Opens who never clicked it"]').first().click();
    const drawer = page.locator('[data-drawer="open"]');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Never', pressed: true })).toBeVisible();
    await expectAccessible(page);
    await expect(main.getByText(/Counts start .* MT \/ .* CT\. Downloads and join clicks are counted on the server, the rest in the browser\./)).toBeVisible();
  });

  test('Time shows where the time goes, and its figures open who spent it (D-282)', async ({ page }) => {
    await open(page, 'view=time');
    const main = page.locator('main');
    await expect(main.getByText('Active Minutes By Day', { exact: true })).toBeVisible();
    for (const head of ['Step', 'Learners', 'Median Time', 'Total Time', 'Never Opened', 'Surface']) await expect(main.getByRole('columnheader', { name: head }).first()).toBeVisible();
    await expect(main.getByText('of which watching').first()).toBeVisible();
    await expect(main.getByText('Time counts only while the page is open, in focus and in use. Idle time after 90 seconds is not counted.')).toBeVisible();
    // A step's Total Time opens the learners behind it, with their active time.
    await main.getByRole('table', { name: 'Time Per Step' }).locator('[data-number]').nth(2).click();
    const drawer = page.locator('[data-drawer="open"]');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('columnheader', { name: 'Active Time' })).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    // A step's Learners opens People, filtered to who spent time on it, with the Time columns.
    await main.getByRole('table', { name: 'Time Per Step' }).locator('[title="Opens People: who spent time on it"]').first().click();
    await expect(page).toHaveURL(/view=people/);
    await expect(main.getByRole('button', { name: /^Remove the filter Time On Week \d+, Step \d+$/ })).toBeVisible();
    await expect(main.getByRole('columnheader', { name: 'Time In Range' })).toBeVisible();
  });

  test('a video’s drawer shows each learner’s visits, added up across visits (D-281)', async ({ page }) => {
    await open(page);
    await page.locator('main [title="Opens who started it"]').first().click();
    const drawer = page.locator('[data-drawer="open"]');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('columnheader', { name: 'Visits' })).toBeVisible();
    const visits = drawer.getByRole('cell').locator('[data-number]').filter({ hasText: /^[1-3]$/ });
    expect(await visits.count()).toBeGreaterThan(0);
    await expectAccessible(page);
  });
});
