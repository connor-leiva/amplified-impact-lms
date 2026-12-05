import { test, expect, type Browser, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { APP_BASE } from '../../lib/prepare';
import { expectAccessible } from '../../lib/a11y';
// The consent words and their version (D-285, D-287). `compliance/` can't resolve `@ai/core`, so this is relative.
import { SMS_OPTIN, SMS_OPTIN_TEXT } from '../../../packages/core/src/sms-consent';

/**
 * D-287: the December waitlist on /ai101, the public form that collects a number, showing the same one SMS box
 * as /learn/account (D-285). The page is the fixture build's `ai101.html`; `POST /api/ai101/waitlist` is answered
 * as the API answers a new sign-up.
 *
 *   form       an optional number and exactly one consent box, unchecked, with Connor's words in full and
 *              "Privacy Policy" and "Terms" linked; accessible; nothing scrolls sideways; phone-sized targets.
 *   joining    a number and a ticked box, submitted: what is sent (the words' version with it), and the
 *              confirmation the visitor sees.
 *
 * `SMS_OPTIN_SHOTS=1` also writes the campaign review's screenshots (the blank form and the submitted state, at a
 * desk and on a phone) to docs/sms/optin/ai101-waitlist-*.png. Off by default, so a test run never writes into the
 * repository.
 */

const SHOTS = process.env.SMS_OPTIN_SHOTS === '1';
const shot = (name: string) => fileURLToPath(new URL(`../../../docs/sms/optin/ai101-waitlist-${name}.png`, import.meta.url));

interface Opened {
  page: Page;
  posts: Record<string, unknown>[];
}

async function open(browser: Browser, width: number): Promise<Opened> {
  const phone = width < 768;
  const ctx = await browser.newContext({
    // For the screenshots, a window tall enough to hold the whole card, so the page's sticky progress bar and
    // Back / Next footer are never stitched over it; the checks themselves run at a real screen's height.
    viewport: { width, height: SHOTS ? 2400 : phone ? 844 : 900 },
    deviceScaleFactor: SHOTS ? 2 : 1,
    ...(phone ? { isMobile: true, hasTouch: true } : {}),
    timezoneId: 'America/Denver',
  });
  const page = await ctx.newPage();
  const posts: Record<string, unknown>[] = [];
  await page.route('**/api/ai101/waitlist', async (r) => {
    posts.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill({ status: 201, json: { ok: true } });
  });
  await page.goto(`${APP_BASE}/ai101#waitlist`);
  await page.locator('#waitlist-form').waitFor();
  await expect(page.locator('#waitlist')).toBeVisible();
  return { page, posts };
}

/** The waitlist's dark card: the form, and after joining, its confirmation. */
const card = (page: Page) => page.locator('#waitlist');

for (const [label, width] of [
  ['desktop', 1440],
  ['mobile', 390],
] as const) {
  test.describe(`/ai101 waitlist, SMS opt-in (D-287) at ${width} @g9`, () => {
    test(`the form: optional number, one unchecked box, the full words and both links (${label})`, async ({ browser }) => {
      const { page } = await open(browser, width);
      const form = page.locator('#waitlist-form');
      const phone = form.getByLabel('Mobile number (optional)');
      await expect(phone).toBeVisible();
      await expect(phone).toHaveValue('');
      await expect(phone).not.toHaveAttribute('required', /.*/);
      // Exactly one box in the form, the consent's own, unchecked and never required.
      await expect(form.getByRole('checkbox')).toHaveCount(1);
      const box = form.getByRole('checkbox', { name: SMS_OPTIN_TEXT });
      await expect(box).not.toBeChecked();
      await expect(box).not.toHaveAttribute('required', /.*/);
      const words = form.locator('label[for="waitlist-sms"]');
      await expect(words).toHaveText(SMS_OPTIN_TEXT);
      await expect(words).toBeVisible();
      await expect(words.getByRole('link', { name: 'Privacy Policy', exact: true })).toHaveAttribute('href', 'https://www.amplifiedimpact.io/privacy');
      await expect(words.getByRole('link', { name: 'Terms', exact: true })).toHaveAttribute('href', 'https://www.amplifiedimpact.io/terms');
      await expect(words.getByRole('link')).toHaveCount(2);
      await expect(form.locator('input[name="smsVersion"]')).toHaveValue(SMS_OPTIN.version);
      await expect(form.getByRole('button', { name: 'Join the Waitlist' })).toBeVisible();
      await expectAccessible(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      if (width < 768) {
        for (const el of [phone, form.getByRole('button', { name: 'Join the Waitlist' })]) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        expect((await box.boundingBox())!.height).toBeGreaterThanOrEqual(24);
      }
      if (SHOTS) await card(page).screenshot({ path: shot(`form-${label}`), animations: 'disabled' });
      await page.context().close();
    });

    test(`joining with the box ticked: what is sent, and the confirmation (${label})`, async ({ browser }) => {
      const { page, posts } = await open(browser, width);
      const form = page.locator('#waitlist-form');
      await form.getByLabel('First name').fill('Sam');
      await form.getByLabel('Email').fill('sam@example.com');
      await form.getByLabel('Mobile number (optional)').fill('801-555-0134');
      await form.getByRole('checkbox', { name: SMS_OPTIN_TEXT }).check();
      await form.getByRole('button', { name: 'Join the Waitlist' }).click();
      const joined = page.locator('#waitlist-joined');
      await expect(joined).toBeVisible();
      await expect(joined).toHaveText("You're on the list. We'll email you about the December agent track.");
      await expect(form).toBeHidden();
      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({ firstName: 'Sam', email: 'sam@example.com', phone: '801-555-0134', smsConsent: true, smsVersion: SMS_OPTIN.version });
      await expectAccessible(page);
      if (SHOTS) await card(page).screenshot({ path: shot(`submitted-${label}`), animations: 'disabled' });
      await page.context().close();
    });
  });
}
