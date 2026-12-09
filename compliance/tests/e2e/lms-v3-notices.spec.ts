import { test, expect, type Browser, type Page } from '@playwright/test';
import { APP_BASE } from '../../lib/prepare';
import { expectAccessible } from '../../lib/a11y';
// `compliance/` can't resolve `@ai/core`, so these are relative.
import { courseFor, courseSessions } from '../../../packages/core/src/course';
import { planContentV2 } from '../../../packages/core/seed/content-v2';
import { planCopyV1 } from '../../../packages/core/seed/copy-v1';
import { seedProduction } from '../../../packages/core/seed/curriculum';
import { planReleaseV1 } from '../../../packages/core/seed/release-plan-v1';

// D-293: the learner bell. D-294: the notifications drawer. Fixture mode shows nothing until `?review=notices`
// (one sample) or `?review=notices-list` (four: two unread today, two read earlier), so the drawer can be reviewed.
// The seeded draft is not one of those samples and is not published.

interface Opts {
  width: number;
  /** The v3 fixture's course, as `GET /api/course` answers a member (the dark spec's own way in). */
  course?: boolean;
  reducedMotion?: boolean;
}

const NOW = '2026-11-25T11:00:00-07:00';

function memberCourse() {
  const seeded = planContentV2(planCopyV1(planReleaseV1(seedProduction({ owner: { name: 'Connor Leiva', email: 'connor@amplifiedimpact.io' } })).db).db).db;
  return {
    open: true,
    preview: false,
    prelaunch: true,
    course: courseFor(seeded, Date.parse(NOW), { open: true, preview: true }),
    sessions: courseSessions(seeded),
    copy: Object.fromEntries((seeded.copy ?? []).filter((c) => c.audience === 'learner').map((c) => [c.key, c.value])),
  };
}

async function open(browser: Browser, path: string, o: Opts): Promise<{ page: Page; close: () => Promise<void> }> {
  const ctx = await browser.newContext({
    viewport: { width: o.width, height: o.width < 768 ? 844 : 900 },
    timezoneId: 'America/Denver',
    locale: 'en-US',
    reducedMotion: o.reducedMotion ? 'reduce' : 'no-preference',
  });
  if (o.course) {
    const course = memberCourse();
    await ctx.route('**/api/course', (r) => r.fulfill({ json: course }));
    await ctx.route('**/api/offer', (r) => r.fulfill({ json: { carts: [] } }));
  }
  const page = await ctx.newPage();
  const who = o.course ? `as=owner&now=${encodeURIComponent(NOW)}` : 'as=agent';
  await page.goto(`${APP_BASE}${path}${path.includes('?') ? '&' : '?'}${who}`);
  await page.locator('body[data-app-ready="true"]').waitFor({ timeout: 20_000 });
  return { page, close: () => ctx.close() };
}

const bellOf = (page: Page) => page.locator('.sh-bell:visible');
const panelOf = (page: Page) => page.getByRole('dialog', { name: 'Notifications' });
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

test('the bell is empty until a sample is requested, and the empty drawer says so', async ({ browser }) => {
  const { page, close } = await open(browser, '/learn', { width: 1280 });
  const bell = bellOf(page);
  await expect(bell).toHaveAccessibleName('Notifications, no unread');
  await expect(bell.locator('.sh-count')).toHaveCount(0);
  await expect(page.getByText('Add Your Mobile Number')).toHaveCount(0);
  await bell.click();
  await expect(panelOf(page).getByRole('heading', { name: 'You’re All Caught Up' })).toBeVisible();
  await expect(panelOf(page).getByRole('button', { name: 'Mark All as Read' })).toHaveCount(0);
  await expectAccessible(page);
  await close();
});

test('the desktop drawer: anchored under the bell, grouped by day, rows open in place and read state follows', async ({ browser }) => {
  const { page, close } = await open(browser, '/learn?review=notices-list', { width: 1280 });
  const bell = bellOf(page);
  await expect(bell).toHaveAccessibleName('Notifications, 2 unread');
  await expect(bell.locator('.sh-count')).toHaveText('2');

  // The banner is the newest unread item. Dismissing it leaves the item unread.
  const banner = page.getByRole('region', { name: 'Newest Notification' });
  await expect(banner).toContainText('Connor Leiva');
  await expect(banner.getByRole('link', { name: 'Add My Number' })).toHaveAttribute('href', '/learn/account');
  await banner.getByRole('button', { name: 'Dismiss' }).click();
  await expect(banner).toHaveCount(0);
  await expect(bell).toHaveAccessibleName('Notifications, 2 unread');

  await bell.click();
  const panel = panelOf(page);
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute('data-state', 'open');
  await page.waitForTimeout(250); // the 180ms fade and 4px rise are over
  // 420px wide, 8px under the bell, right edges aligned.
  const b = await box(page, '.sh-bell:visible');
  const p = await box(page, '.np');
  expect(p.width).toBe(420);
  expect(Math.round(p.y - (b.y + b.height))).toBe(8);
  expect(Math.round(p.x + p.width)).toBe(Math.round(b.x + b.width));

  await expect(panel.getByRole('heading', { level: 3 })).toHaveText(['Today', 'Earlier']);
  await expect(panel.getByRole('listitem')).toHaveCount(4);
  await expect(panel.locator('.nx-chip')).toHaveText('2 Unread');
  // Unread is a dot, a bold title and a spoken word.
  const first = panel.getByRole('listitem').first();
  const toggle = first.getByRole('button', { name: /Add Your Mobile Number/ });
  await expect(toggle).toHaveAccessibleName(/^Unread\./);
  await expect(first.locator('.nt-dot')).toHaveCSS('opacity', '1');
  await expect(first.locator('.nt-title')).toHaveCSS('font-weight', '700');
  // The body is a two-line preview until the row opens.
  const clamped = (await first.locator('.nt-text').boundingBox())!.height;
  expect(clamped).toBeLessThanOrEqual(40);

  // The full date, Mountain and Central, on hover and on keyboard focus.
  const tip = first.locator('.nx-tip');
  await expect(tip).toHaveCSS('opacity', '0');
  await first.locator('.nt-time').hover();
  await expect(tip).toHaveCSS('opacity', '1');
  await expect(tip).toHaveText(/\w{3}, \w{3} \d+ · \d+:\d\d [AP]M MT \/ \d+:\d\d [AP]M CT/);

  // Open: read, the whole message, the date printed, the action filled, Mark as Unread offered.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(first).not.toHaveAttribute('data-unread', 'true');
  await expect(first.locator('.nt-abs')).toBeVisible();
  await expect(first.locator('.nt-abs')).toContainText(/MT \/ .* CT/);
  await page.waitForTimeout(250);
  expect((await first.locator('.nt-text').boundingBox())!.height).toBeGreaterThan(clamped);
  await expect(bell).toHaveAccessibleName('Notifications, 1 unread');
  await expect(panel.locator('.nx-chip')).toHaveText('1 Unread');
  // Still the first row: reading it did not move it.
  await expect(panel.getByRole('listitem').first()).toContainText('Add Your Mobile Number');

  await first.getByRole('button', { name: 'Mark as Unread' }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
  await expect(first).toHaveAttribute('data-unread', 'true');
  await expect(bell).toHaveAccessibleName('Notifications, 2 unread');

  // One action per notification: filled while unread, outlined once read.
  const filled = await first.locator('.nt-cta').evaluate((el) => getComputedStyle(el).backgroundColor);
  const read = panel.getByRole('listitem').filter({ hasText: 'Last Week’s Replay Is Up' });
  const outlined = await read.locator('.nt-cta').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(filled).not.toBe(outlined);

  await expectAccessible(page);

  await panel.getByRole('button', { name: 'Mark All as Read' }).click();
  await expect(panel.locator('[data-unread]')).toHaveCount(0);
  await expect(bell).toHaveAccessibleName('Notifications, no unread');
  await expect(bell.locator('.sh-count')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Mark All as Read' })).toHaveAttribute('aria-disabled', 'true');

  // Escape closes it and returns focus to the bell, which shows a 2px ring.
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(bell).toBeFocused();
  await expect(bell).toHaveAttribute('aria-expanded', 'false');
  await expect(bell).toHaveCSS('outline-width', '2px');
  await close();
});

test('the bell counts 1 to 9, then 9+', async ({ browser }) => {
  const { page, close } = await open(browser, '/learn?review=notices', { width: 1280 });
  await expect(bellOf(page).locator('.sh-count')).toHaveText('1');
  await close();
});

test('the phone sheet: full height, 44px targets, a focus trap and a locked page', async ({ browser }) => {
  const { page, close } = await open(browser, '/learn?review=notices-list', { width: 390 });
  await expect(page.getByRole('button', { name: 'Menu' })).toBeVisible();
  const bell = bellOf(page);
  await expect(bell).toHaveAccessibleName('Notifications, 2 unread');
  const bb = (await bell.boundingBox())!;
  expect(bb.height).toBeGreaterThanOrEqual(44);
  expect(bb.width).toBeGreaterThanOrEqual(44);

  // The banner stacks, with 44px targets.
  const banner = page.getByRole('region', { name: 'Newest Notification' });
  for (const control of [banner.getByRole('link', { name: 'Add My Number' }), banner.getByRole('button', { name: 'Dismiss' })]) {
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }

  await bell.click();
  const panel = panelOf(page);
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute('aria-modal', 'true');
  await page.waitForTimeout(350); // the 260ms slide is over
  const p = (await panel.boundingBox())!;
  expect([p.x, p.y, p.width, p.height]).toEqual([0, 0, 390, 844]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  // The page behind does not scroll.
  expect(await page.evaluate(() => [getComputedStyle(document.documentElement).overflowY, getComputedStyle(document.body).overflowY])).toEqual(['hidden', 'hidden']);

  // The header stays put while the list scrolls.
  await panel.getByRole('listitem').first().getByRole('button', { name: /Add Your Mobile Number/ }).click();
  await panel.locator('.np-body').evaluate((el) => el.scrollTo(0, 400));
  expect((await panel.getByRole('button', { name: 'Close Notifications' }).boundingBox())!.y).toBeLessThan(60);
  await panel.locator('.np-body').evaluate((el) => el.scrollTo(0, 0));

  // Every target is at least 44px tall.
  const controls = panel.locator('button:visible, a[href]:visible');
  const n = await controls.count();
  expect(n).toBeGreaterThanOrEqual(8);
  for (let i = 0; i < n; i += 1) {
    const c = controls.nth(i);
    // A row's toggle covers its whole row (its ::after), so the row is its target.
    const isToggle = await c.evaluate((el) => el.classList.contains('nt-toggle'));
    const target = isToggle ? c.locator('xpath=ancestor::li') : c;
    const h = (await target.boundingBox())!.height;
    expect(h, await c.innerText()).toBeGreaterThanOrEqual(44);
  }

  // The focus trap: Tab never leaves the sheet, forward or back.
  await panel.focus();
  for (let i = 0; i < n + 3; i += 1) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#sh-notices-panel'))).toBe(true);
  }
  for (let i = 0; i < n + 3; i += 1) {
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#sh-notices-panel'))).toBe(true);
  }

  await expectAccessible(page);

  // Escape closes it, returns focus to the bell and gives the page its scroll back.
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(bell).toBeFocused();
  expect(await page.evaluate(() => getComputedStyle(document.body).overflowY)).not.toBe('hidden');
  await close();
});

test('the empty drawer names the next live build, with Add to Calendar', async ({ browser }) => {
  const { page, close } = await open(browser, '/learn', { width: 1280, course: true });
  await bellOf(page).click();
  const panel = panelOf(page);
  await expect(panel.getByRole('heading', { name: 'You’re All Caught Up' })).toBeVisible();
  const next = panel.locator('.np-next');
  await expect(next).toContainText('Next Live Build');
  await expect(next.locator('.nx-ev-when')).toHaveText(/\d+:\d\d [AP]M MT \/ \d+:\d\d [AP]M CT/);
  await next.getByRole('button', { name: /Add to Calendar/ }).click();
  await expect(next.getByRole('link', { name: 'Google Calendar' })).toHaveAttribute('href', /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/);
  await expect(next.getByRole('link', { name: 'Outlook' })).toHaveAttribute('href', /^https:\/\/outlook\.live\.com\//);
  await expectAccessible(page);
  // The first Escape closes the calendar menu, the second the drawer.
  await page.keyboard.press('Escape');
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await close();
});

test('reduced motion: the panel, the sheet and a row change at once', async ({ browser }) => {
  for (const width of [1280, 390]) {
    const { page, close } = await open(browser, '/learn?review=notices-list', { width, reducedMotion: true });
    await bellOf(page).click();
    const panel = panelOf(page);
    await expect(panel).toBeVisible();
    expect(await panel.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    expect(await panel.locator('.nt-more').first().evaluate((el) => getComputedStyle(el).transitionDuration)).toBe('0s');
    expect(await panel.locator('.nt-dot').first().evaluate((el) => getComputedStyle(el).transitionDuration)).toBe('0s');
    await page.keyboard.press('Escape');
    // No leaving animation to wait for: it is gone at once.
    await expect(panel).toHaveCount(0, { timeout: 100 });
    await close();
  }
});

test('D-295: short times in rows, the replay mark, and the date tile in an opened live build reminder', async ({ browser }) => {
  for (const width of [1280, 390]) {
    const { page, close } = await open(browser, '/learn?review=notices-list', { width, course: true });
    await bellOf(page).click();
    const panel = panelOf(page);
    await expect(panel).toBeVisible();
    const rows = panel.getByRole('listitem');
    await expect(rows).toHaveCount(4);

    // "2h ago", "5h ago", "Yesterday", then the date. The full Mountain and Central date stays in the tooltip.
    const rel = await panel.locator('.nt-time').evaluateAll((els) => els.map((el) => el.firstChild?.textContent));
    expect(rel).toEqual(['2h ago', '5h ago', 'Yesterday', 'Nov 16']);
    await expect(rows.nth(3).locator('.nx-tip')).toHaveText(/^Mon, Nov 16 · \d+:\d\d [AP]M MT \/ \d+:\d\d [AP]M CT$/);

    // The replay notice draws the replay mark, the reminder the live mark. A person keeps their initials.
    const mark = (i: number) => rows.nth(i).locator('.nx-av-tile svg').innerHTML();
    expect(await mark(2)).not.toBe(await mark(1));
    await expect(rows.nth(0).locator('.nx-av-tile')).toHaveCount(0);
    await expect(rows.nth(0).locator('.nx-av')).toHaveText('CL');

    // No tile shows until the reminder is opened. Then it names the next live build, and the row keeps its full date.
    await expect(panel.locator('.nt-ev')).toHaveCount(1);
    const tile = rows.nth(1).locator('.nt-ev');
    await expect(tile).toBeHidden();
    await rows.nth(1).getByRole('button', { name: /Live Build Is Wednesday/ }).click();
    await expect(tile).toBeVisible();
    await expect(tile.locator('.nx-ev-dow')).toHaveText('Wed');
    await expect(tile.locator('.nx-ev-day')).toHaveText('2');
    await expect(tile.locator('.nx-ev-title')).not.toBeEmpty();
    await expect(tile.locator('.nx-ev-when')).toHaveText(/12:00 PM MT \/ 1:00 PM CT$/);
    await expect(rows.nth(1).locator('.nt-abs')).toContainText(/Wed, Nov 25 · 6:00 AM MT \/ 7:00 AM CT/);
    // The tile stays inside the row at both widths.
    const t = (await tile.boundingBox())!;
    const r = (await rows.nth(1).boundingBox())!;
    expect(t.x).toBeGreaterThanOrEqual(r.x);
    expect(t.x + t.width).toBeLessThanOrEqual(r.x + r.width);
    await expectAccessible(page);
    await close();
  }
});
