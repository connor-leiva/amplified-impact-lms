import { test, expect, type Browser, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { APP_BASE } from '../../lib/prepare';
import { expectAccessible } from '../../lib/a11y';
// The consent words and their version (D-285, D-287, D-288). `compliance/` can't resolve `@ai/core`, so this is relative.
import { SMS_OPTIN } from '../../../packages/core/src/sms-consent';

/**
 * D-287, D-288, D-289: the December waitlist on /ai101, a public form that collects a number, showing the same two
 * SMS boxes as /learn/account and the pre-checkout page in front of every Payment Link. The page is the fixture build's `ai101.html`;
 * `POST /api/ai101/waitlist` is answered as the API answers a new sign-up.
 *
 *   form       an optional number and exactly two consent boxes, both unchecked and never required, reminders
 *              first, each with Connor's words in full, and under both "See our Privacy Policy and Terms." with
 *              both linked, the only links in the form (D-289: the line under the button links nothing);
 *              accessible; nothing scrolls sideways; phone-sized targets.
 *   joining    a number and both boxes ticked, submitted: what is sent (each box, and the words' version with
 *              them), and the confirmation the visitor sees. Box 2 alone, and no box and no number, are sent as such.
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
  test.describe(`/ai101 waitlist, SMS opt-in (D-287, D-288, D-289) at ${width} @g9`, () => {
    test(`the form: optional number, two unchecked boxes in order, the full words and both links (${label})`, async ({ browser }) => {
      const { page } = await open(browser, width);
      const form = page.locator('#waitlist-form');
      const phone = form.getByLabel('Mobile number (optional)');
      await expect(phone).toBeVisible();
      await expect(phone).toHaveValue('');
      await expect(phone).not.toHaveAttribute('required', /.*/);
      // Exactly two boxes in the form, the consents' own: reminders first, then offers. Unchecked, never required.
      const boxes = form.getByRole('checkbox');
      await expect(boxes).toHaveCount(2);
      await expect(boxes.nth(0)).toHaveAccessibleName(SMS_OPTIN.program);
      await expect(boxes.nth(1)).toHaveAccessibleName(SMS_OPTIN.marketing);
      for (const [id, words] of [
        ['waitlist-sms', SMS_OPTIN.program],
        ['waitlist-sms-marketing', SMS_OPTIN.marketing],
      ] as const) {
        const box = form.locator(`#${id}`);
        await expect(box).not.toBeChecked();
        await expect(box).not.toHaveAttribute('required', /.*/);
        const label = form.locator(`label[for="${id}"]`);
        await expect(label).toHaveText(words);
        await expect(label).toBeVisible();
        await expect(label.getByRole('link')).toHaveCount(0);
      }
      const note = form.locator('.wl-sms-note');
      await expect(note).toHaveText(SMS_OPTIN.footer);
      await expect(note.getByRole('link', { name: 'Privacy Policy', exact: true })).toHaveAttribute('href', 'https://www.amplifiedimpact.io/privacy');
      await expect(note.getByRole('link', { name: 'Terms', exact: true })).toHaveAttribute('href', 'https://www.amplifiedimpact.io/terms');
      await expect(note.getByRole('link')).toHaveCount(2);
      // The footer sits under both boxes.
      expect((await note.boundingBox())!.y).toBeGreaterThan((await form.locator('#waitlist-sms-marketing').boundingBox())!.y);
      await expect(form.locator('input[name="smsVersion"]')).toHaveValue(SMS_OPTIN.version);
      await expect(form.getByRole('button', { name: 'Join the Waitlist' })).toBeVisible();
      // D-289: one Privacy Policy and Terms line, by the boxes. The line under the button names both, with no second link.
      await expect(form.locator('.wl-legal')).toBeVisible();
      await expect(form.locator('.wl-legal').getByRole('link')).toHaveCount(0);
      await expect(form.getByRole('link')).toHaveCount(2);
      await expect(card(page).getByRole('heading', { level: 2 })).toHaveText('Save Your Spot for December!');
      await expectAccessible(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      if (width < 768) {
        for (const el of [phone, form.getByRole('button', { name: 'Join the Waitlist' })]) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        for (const id of ['waitlist-sms', 'waitlist-sms-marketing']) expect((await form.locator(`#${id}`).boundingBox())!.height).toBeGreaterThanOrEqual(24);
      }
      if (SHOTS) await card(page).screenshot({ path: shot(`form-${label}`), animations: 'disabled' });
      await page.context().close();
    });

    test(`joining with both boxes ticked: what is sent, and the confirmation (${label})`, async ({ browser }) => {
      const { page, posts } = await open(browser, width);
      const form = page.locator('#waitlist-form');
      await form.getByLabel('First name').fill('Sam');
      await form.getByLabel('Email').fill('sam@example.com');
      await form.getByLabel('Mobile number (optional)').fill('801-555-0134');
      await form.locator('#waitlist-sms').check();
      await form.locator('#waitlist-sms-marketing').check();
      await form.getByRole('button', { name: 'Join the Waitlist' }).click();
      const joined = page.locator('#waitlist-joined');
      await expect(joined).toBeVisible();
      await expect(joined).toHaveText("You're on the list. We'll email you about the December agent track.");
      await expect(form).toBeHidden();
      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({ firstName: 'Sam', email: 'sam@example.com', phone: '801-555-0134', smsConsent: true, smsMarketing: true, smsVersion: SMS_OPTIN.version });
      await expectAccessible(page);
      if (SHOTS) await card(page).screenshot({ path: shot(`submitted-${label}`), animations: 'disabled' });
      await page.context().close();
    });

    test(`box 2 alone, and no box with no number, are sent as such (${label})`, async ({ browser }) => {
      const { page, posts } = await open(browser, width);
      const form = page.locator('#waitlist-form');
      await form.getByLabel('First name').fill('Ana');
      await form.getByLabel('Email').fill('ana@example.com');
      await form.getByRole('button', { name: 'Join the Waitlist' }).click();
      await expect(page.locator('#waitlist-joined')).toBeVisible();
      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({ firstName: 'Ana', email: 'ana@example.com', smsConsent: false, smsMarketing: false });
      expect(posts[0]).not.toHaveProperty('phone');
      expect(posts[0]).not.toHaveProperty('smsVersion');
      await page.context().close();

      const second = await open(browser, width);
      const again = second.page.locator('#waitlist-form');
      await again.getByLabel('First name').fill('Lee');
      await again.getByLabel('Email').fill('lee@example.com');
      await again.getByLabel('Mobile number (optional)').fill('801-555-0177');
      await again.locator('#waitlist-sms-marketing').check();
      await again.getByRole('button', { name: 'Join the Waitlist' }).click();
      await expect(second.page.locator('#waitlist-joined')).toBeVisible();
      expect(second.posts[0]).toMatchObject({ phone: '801-555-0177', smsConsent: false, smsMarketing: true, smsVersion: SMS_OPTIN.version });
      await second.page.context().close();
    });
  });
}
