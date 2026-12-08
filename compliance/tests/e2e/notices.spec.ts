import { test, expect, type Browser, type Page } from '@playwright/test';
import { APP_BASE } from '../../lib/prepare';
import { expectAccessible } from '../../lib/a11y';

// D-293: Cohort > Notifications. The seeded announcement is a draft. Preview does not publish it.
// Publish is a separate control. This fixture keeps the draft in the tab only, so a learner never sees it.

async function open(browser: Browser, width: number): Promise<{ page: Page; close: () => Promise<void> }> {
  const ctx = await browser.newContext({ viewport: { width, height: width < 768 ? 844 : 900 }, timezoneId: 'America/Denver' });
  const page = await ctx.newPage();
  await page.goto(`${APP_BASE}/admin/cohort/dec26/notifications?as=admin`);
  await page.locator('body[data-app-ready="true"]').waitFor({ timeout: 20_000 });
  return { page, close: () => ctx.close() };
}

test('a draft can be previewed and is published only from Publish', async ({ browser }) => {
  const { page, close } = await open(browser, 1280);
  await expect(page.getByRole('tab', { name: 'Notifications' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: /Add Your Mobile Number/ })).toContainText('Draft');
  await expect(page.getByLabel('Message')).toHaveValue(/Add your mobile number and check the text box/);
  await page.getByRole('button', { name: 'Preview' }).click();
  const preview = page.getByRole('dialog', { name: 'Preview' });
  await expect(preview).toContainText('Connor Leiva');
  await expect(preview).toContainText('Add My Number');
  await expect(preview).toContainText('Opens /learn/account');
  await expect(preview).toContainText('Learners do not see this until you publish it.');
  await preview.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Publish Announcement' });
  await expect(confirm).toContainText('Nothing is emailed or texted.');
  await confirm.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByRole('button', { name: /Add Your Mobile Number/ })).toContainText('Published');
  await expectAccessible(page);
  await close();
});

test('the composer fits a phone', async ({ browser }) => {
  const { page, close } = await open(browser, 390);
  await expect(page.getByRole('button', { name: 'Preview' })).toBeVisible();
  await expect(page.getByLabel('Link')).toHaveValue('/learn/account');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await close();
});
