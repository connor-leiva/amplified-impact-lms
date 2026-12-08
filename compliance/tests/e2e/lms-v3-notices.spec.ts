import { test, expect, type Browser, type Page } from '@playwright/test';
import { APP_BASE } from '../../lib/prepare';
import { expectAccessible } from '../../lib/a11y';

// D-293: the learner bell. Fixture mode shows nothing until `?review=notices`, which draws one sample
// so the panel can be reviewed. The seeded draft is not that sample and is not published.

async function open(browser: Browser, path: string, width: number): Promise<{ page: Page; close: () => Promise<void> }> {
  const ctx = await browser.newContext({ viewport: { width, height: width < 768 ? 844 : 900 }, timezoneId: 'America/Denver', locale: 'en-US' });
  const page = await ctx.newPage();
  await page.goto(`${APP_BASE}${path}${path.includes('?') ? '&' : '?'}as=agent`);
  await page.locator('body[data-app-ready="true"]').waitFor({ timeout: 20_000 });
  return { page, close: () => ctx.close() };
}

test('the bell is empty until a sample is requested, and the sample can be marked read', async ({ browser }) => {
  const closed = await open(browser, '/learn', 1280);
  const bell = closed.page.getByRole('button', { name: 'Notifications' });
  await expect(bell).toBeVisible();
  await expect(closed.page.getByText('Add Your Mobile Number')).toHaveCount(0);
  await bell.click();
  await expect(closed.page.getByRole('dialog', { name: 'Notifications' })).toContainText('No notifications yet.');
  await closed.close();

  const openSample = await open(browser, '/learn?review=notices', 1280);
  const banner = openSample.page.locator('.sh-banner');
  await expect(banner).toContainText('Connor Leiva');
  await openSample.page.getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(banner).toHaveCount(0);
  await openSample.page.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  const panel = openSample.page.getByRole('dialog', { name: 'Notifications' });
  await expect(panel).toContainText('Add Your Mobile Number');
  await expect(panel.getByRole('link', { name: 'Add My Number' })).toHaveAttribute('href', '/learn/account');
  await panel.getByRole('button', { name: 'Mark as Read' }).click();
  await expect(panel).toContainText('Read');
  await expect(openSample.page.getByRole('button', { name: 'Notifications' })).toBeVisible();
  await expectAccessible(openSample.page);
  await openSample.close();
});

test('the phone bell sits with the menu and the panel opens', async ({ browser }) => {
  const { page, close } = await open(browser, '/learn?review=notices', 390);
  await expect(page.getByRole('button', { name: 'Menu' })).toBeVisible();
  const bell = page.getByRole('button', { name: 'Notifications, 1 unread' });
  await expect(bell).toBeVisible();
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(bell).toBeVisible();
  await bell.click();
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await close();
});
