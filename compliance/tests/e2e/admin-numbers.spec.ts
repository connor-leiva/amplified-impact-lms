import { test, expect, type Page } from '@playwright/test';
import { APP_BASE, PARITY_NOW, PARITY_QUERY, PARITY_TZ } from '../../lib/admin-r2';

/**
 * R-5 audit (D-267; ADMIN-RESTRUCTURE-SPEC.md § 4 rule 1 and § 6: "a test that walks every screen of this work and fails
 * on a number that is not a link"). Connor, Nov 26: "Add the spec's test that fails on any admin number without a link".
 *
 * A number is what rule 1 lists, as the screens mark it (`data-number`): a stat tile's figure, a fact strip's value, a
 * tab's count, a readiness or seats bar's figure and a Needs You row. Each one that counts something (a value with a
 * digit that is not a date or a time) must sit inside a link or a button, so it opens the list it counts. A date
 * ("Sun, Nov 29 · 12:00 PM MT / 1:00 PM CT") opens nothing by this rule.
 *
 * It walks every screen of R-5 (the Overview (the mockup's Home since D-270), Program and its pages (D-265), every Cohort tab for December and for January as a draft, People's
 * tabs and Utah Life, Revenue's Summary (D-269), Payments and Plans & Upgrades) on the mockup's data (the parity fixture), at 1440. The planted check at the end
 * proves it fails on a number that is not a link.
 */

const SCREENS = [
  '/admin',
  '/admin/program',
  // D-265 (R-5 Phase 6): a week, Course Settings and the Resource Vault, and the week's Cohort › Submissions.
  '/admin/program/weeks/accelerator-week-1',
  '/admin/program/course',
  '/admin/program/vault',
  '/admin/cohort/dec26',
  '/admin/cohort/dec26/submissions',
  // D-268 (R-5 Phase 7): Cohort › Submissions' other three views, Cohort › People's Learners and January's People.
  '/admin/cohort/dec26/submissions?view=teams',
  '/admin/cohort/dec26/submissions?view=asks',
  '/admin/cohort/dec26/submissions?view=files',
  '/admin/cohort/dec26/people?tab=learners',
  '/admin/cohort/jan27/people',
  '/admin/cohort/dec26/schedule',
  // D-278 (Learner Insights): Cohort › Insights, each of its six views and the two other sides of its segmented controls.
  '/admin/cohort/dec26/insights',
  '/admin/cohort/dec26/insights?by=learner',
  '/admin/cohort/dec26/insights?view=steps',
  '/admin/cohort/dec26/insights?view=steps&rows=teams',
  '/admin/cohort/dec26/insights?view=time',
  '/admin/cohort/dec26/insights?view=people',
  '/admin/cohort/dec26/insights?view=clicks',
  '/admin/cohort/dec26/insights?view=usage',
  '/admin/cohort/dec26/people',
  '/admin/cohort/dec26/announcements',
  '/admin/cohort/dec26/settings',
  '/admin/cohort/jan27',
  '/admin/cohort/jan27/schedule',
  '/admin/cohort/jan27/settings',
  // D-270 (R-5 Phase 9): People filtered, as the Overview's audience bar opens it.
  '/admin/people?gotIn=plan%3Acohort',
  '/admin/people',
  '/admin/people/teams',
  '/admin/people/groups/utah-life',
  // D-269 (R-5 Phase 8): Revenue › Summary, both periods: each figure opens the payments behind it, or this page's
  // section that lists them; a cohort card's seat count opens its Enrollment.
  '/admin/revenue',
  '/admin/revenue?period=month',
  '/admin/revenue/payments',
  '/admin/revenue/plans',
];
// Not walked, and why (D-267, "Decided overnight"): Revenue › Usage is today's Usage, whose figures are counters
// (requests, storage) with no list behind them, a page R-5 wraps and has not built. Revenue › Summary is walked since
// Phase 8 (D-267 left it out "for Phase 8").

/** A date or a time, not a count: a weekday or a month with a day, a clock, MT or CT. */
const DATE = /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun),|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d|\b\d{1,2}:\d{2}\b|\b(AM|PM|MT|CT)\b/;

async function open(page: Page, path: string): Promise<void> {
  await page.clock.setFixedTime(new Date(PARITY_NOW));
  await page.goto(`${APP_BASE}${path}${path.includes('?') ? '&' : '?'}${PARITY_QUERY}`);
  await page.locator('body[data-app-ready="true"]').waitFor();
  await page.locator('main').waitFor();
  await page.waitForTimeout(300);
}

/** Every marked number on the page that counts something and opens nothing. */
async function unlinked(page: Page): Promise<string[]> {
  return page.locator('main [data-number]').evaluateAll(
    (els, date) =>
      els
        .map((el) => ({ el, text: (el.textContent ?? '').replace(/\s+/g, ' ').trim() }))
        .filter(({ el, text }) => /\d/.test(text) && !new RegExp(date).test(text) && (el as HTMLElement).offsetParent !== null)
        .filter(({ el }) => !el.closest('a[href], button, [role="tab"], [role="button"], [role="link"]'))
        .map(({ text }) => text),
    DATE.source,
  );
}

test.describe('every admin number opens the list it counts (D-267, spec § 4 rule 1) @console', () => {
  test.use({ viewport: { width: 1440, height: 900 }, timezoneId: PARITY_TZ, locale: 'en-US' });

  for (const path of SCREENS) {
    test(`no number without a link: ${path}`, async ({ page }) => {
      await open(page, path);
      const marked = await page.locator('main [data-number]').count();
      expect(await unlinked(page), `${path}: numbers that open nothing`).toEqual([]);
      // The walk saw something to check on the pages that have numbers.
      if (path === '/admin' || path === '/admin/cohort/dec26' || path === '/admin/cohort/jan27' || path === '/admin/revenue') expect(marked).toBeGreaterThan(0);
    });
  }

  // D-283: a learner's timeline, in Insights' drawer and on the person page's Learning Activity tab. Its three facts are
  // buttons that filter the timeline. Scoped to the timeline itself: the person page's key facts (the User ID) are not
  // counts and predate this walk.
  test('a learner’s timeline marks only numbers that open something (D-283)', async ({ page }) => {
    const loose = (scope: string) =>
      page.locator(`${scope} [data-number]`).evaluateAll((els) => els.filter((el) => /\d/.test(el.textContent ?? '') && !el.closest('a[href], button, [role="button"], [role="link"]')).map((el) => el.textContent));
    await open(page, '/admin/cohort/dec26/insights?view=people');
    await page.locator('main').getByText('Riley Chen (made up)').first().click();
    await expect(page.locator('[data-drawer="open"]')).toBeVisible();
    expect(await page.locator('[data-drawer="open"] [data-number]').count()).toBeGreaterThan(0);
    expect(await loose('[data-drawer="open"]')).toEqual([]);
    await open(page, '/admin/people/u_1042?tab=insights');
    await expect(page.getByRole('tab', { name: 'Learning Activity' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('main [data-timeline]')).toBeVisible();
    expect(await page.locator('main [data-timeline] [data-number]').count()).toBe(3);
    expect(await loose('main [data-timeline]')).toEqual([]);
  });

  // R-5 Phase 9 (D-270): the Overview is the mockup's `Home`; "Build completion" went with today's five stats. Each tile,
  // Needs You row and audience segment opens the list it counts.
  test('the Overview’s numbers open what they count (D-270)', async ({ page }) => {
    await open(page, '/admin');
    const main = page.locator('main');
    const href = (re: RegExp) => main.getByRole('link', { name: re }).first().getAttribute('href');
    expect(await href(/^Program/)).toBe('/admin/program');
    expect(await href(/^Cohort\b.*of 200 seats/)).toBe('/admin/cohort/dec26');
    expect(await href(/^People\b.*with a sign-in/)).toBe('/admin/people');
    expect(await href(/^Revenue\b.*collected/)).toBe('/admin/revenue');
    expect(await href(/^5 sessions have no Zoom link/)).toBe('/admin/cohort/dec26/schedule');
    expect(await href(/^3 payments failed/)).toBe('/admin/revenue/payments/failed');
    expect(await href(/^8\s*Utah Life/)).toBe('/admin/people?gotIn=group%3Autah-life');
  });

  test('the walk fails on a number that is not a link (a planted one)', async ({ page }) => {
    await open(page, '/admin');
    await page.evaluate(() => {
      const plant = document.createElement('span');
      plant.setAttribute('data-number', '');
      plant.textContent = '42 learners';
      document.querySelector('main')!.appendChild(plant);
    });
    expect(await unlinked(page)).toEqual(['42 learners']);
  });
});
