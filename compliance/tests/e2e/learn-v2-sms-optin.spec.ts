import { test, expect, type Browser, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { APP_BASE } from '../../lib/prepare';
import { expectAccessible } from '../../lib/a11y';
// The course as the API sends it, built from the deployed seed, and the consent words (Connor's, D-285, D-288). `compliance/` can't
// resolve `@ai/core`, so these are relative; the seed's own imports are relative too.
import { courseFor, courseSessions } from '../../../packages/core/src/course';
import { COHORT_ONE_LIVE_UNTIL } from '../../../packages/core/src/offer';
import { SMS_OPTIN } from '../../../packages/core/src/sms-consent';
import { planContentV2 } from '../../../packages/core/seed/content-v2';
import { planCopyV1 } from '../../../packages/core/seed/copy-v1';
import { seedProduction } from '../../../packages/core/seed/curriculum';
import { planReleaseV1 } from '../../../packages/core/seed/release-plan-v1';

/**
 * D-285, D-288: the learner's SMS opt-in on /learn/account, in the fixture build (the learner v2 flag on), with
 * `GET /api/me/sms` and `PUT /api/me/sms` answered as the API would for a learner with nothing on record.
 *
 *   form       an optional number and exactly two consent boxes, both unchecked and never required, reminders
 *              first, each with Connor's words in full, and under both "See our Privacy Policy and Terms." with
 *              both linked; accessible; nothing scrolls sideways; phone-sized targets.
 *   opt-in     a number and both boxes checked, saved: what is sent, and the confirmation the learner sees.
 *   box 2      box 2 alone, saved as such.
 *
 * `SMS_OPTIN_SHOTS=1` also writes the screenshots the Twilio campaign review asks for (the blank form and
 * the submitted state, at a desk and on a phone) to docs/sms/optin/learn-account-*.png (D-287 named each form's
 * own). Off by default, so a test run never writes into the repository.
 */

const NOW = '2026-12-04T10:00:00-07:00';
const at = Date.parse(NOW);
const db = planContentV2(planCopyV1(planReleaseV1(seedProduction({ owner: { name: 'Connor Leiva', email: 'connor@amplifiedimpact.io' } })).db).db).db;
const course = {
  open: true,
  preview: false,
  prelaunch: true,
  course: courseFor(db, at, { open: true, preview: true }),
  sessions: courseSessions(db),
  copy: Object.fromEntries((db.copy ?? []).filter((c) => c.audience === 'learner').map((c) => [c.key, c.value])),
};
const skills = {
  plans: [{ kind: 'cohort', status: 'active', paidThrough: COHORT_ONE_LIVE_UNTIL }],
  accessGroups: [],
  paused: false,
  courseOpensAt: null,
  teamHub: true,
  skills: Array.from({ length: 53 }, (_, i) => ({ id: `s${i}`, title: 'Skill', summary: '', sets: i < 30 ? 'owner_ops' : i < 50 ? 'agent' : 'both', free: false, releasedAt: 0, state: 'open', opensAt: null, files: [] })),
};
const password = { hasPassword: true, changedAt: Date.parse('2026-11-12T16:00:00Z') };
const NOTHING = { phone: null, consent: false, consentAt: null, optedOutAt: null, marketing: false, marketingAt: null, marketingOptedOutAt: null, version: SMS_OPTIN.version };

const SHOTS = process.env.SMS_OPTIN_SHOTS === '1';
const shot = (name: string) => fileURLToPath(new URL(`../../../docs/sms/optin/learn-account-${name}.png`, import.meta.url));

interface Opened {
  page: Page;
  saves: Record<string, unknown>[];
}

async function open(browser: Browser, width: number): Promise<Opened> {
  const phone = width < 768;
  const ctx = await browser.newContext({
    // For the screenshots, a phone tall enough to hold the whole Profile card, so the app's sticky header is never
    // stitched over it; the checks themselves run at a real phone's height.
    viewport: { width, height: phone ? (SHOTS ? 2400 : 844) : 900 },
    deviceScaleFactor: SHOTS ? 2 : 1,
    ...(phone ? { isMobile: true, hasTouch: true } : {}),
    timezoneId: 'America/Denver',
  });
  const page = await ctx.newPage();
  const saves: Record<string, unknown>[] = [];
  await page.route('**/api/course', (r) => r.fulfill({ json: course }));
  await page.route('**/api/skills', (r) => r.fulfill({ json: skills }));
  await page.route('**/api/auth/password', (r) => r.fulfill({ json: password }));
  await page.route('**/api/me/sms', async (r) => {
    if (r.request().method() !== 'PUT') return r.fulfill({ json: NOTHING });
    const body = r.request().postDataJSON() as Record<string, unknown>;
    saves.push(body);
    // As the API answers a save at 801-555-0134: stored as E.164, each ticked box consented now.
    const consent = body.consent === true;
    const marketing = body.marketing === true;
    return r.fulfill({
      json: { ...NOTHING, phone: '+18015550134', consent, consentAt: consent ? at : null, marketing, marketingAt: marketing ? at : null },
    });
  });
  await page.goto(`${APP_BASE}/learn/account?as=owner&now=${encodeURIComponent(NOW)}`);
  await page.waitForSelector('body[data-app-ready="true"]');
  await page.locator('form[data-sms-optin]').waitFor();
  return { page, saves };
}

/** The Profile card, scrolled into view, which holds the whole form. */
const profile = (page: Page) => page.getByRole('region', { name: 'Profile' });

for (const [label, width] of [
  ['desktop', 1440],
  ['mobile', 390],
] as const) {
  test.describe(`learner portal v2, SMS opt-in (D-285, D-288) at ${width} @g9`, () => {
    test(`the form: optional number, two unchecked boxes in order, the full words and both links (${label})`, async ({ browser }) => {
      const { page } = await open(browser, width);
      const phone = page.getByLabel('Mobile number (optional)');
      await expect(phone).toBeVisible();
      await expect(phone).toHaveValue('');
      await expect(phone).not.toHaveAttribute('required', /.*/);
      // Exactly two boxes on the page, the consents' own: reminders first, then offers. Unchecked, never required.
      const boxes = page.getByRole('checkbox');
      await expect(boxes).toHaveCount(2);
      const form = page.locator('form[data-sms-optin]');
      const labels = [];
      for (const [i, box, words] of [
        [0, 'program', SMS_OPTIN.program],
        [1, 'marketing', SMS_OPTIN.marketing],
      ] as const) {
        const el = boxes.nth(i);
        await expect(el).toHaveAccessibleName(words);
        await expect(el).not.toBeChecked();
        await expect(el).not.toHaveAttribute('required', /.*/);
        const label = form.locator(`[data-sms-box="${box}"] label`);
        await expect(label).toHaveText(words);
        await expect(label).toBeVisible();
        await expect(label.getByRole('link')).toHaveCount(0);
        labels.push(label);
      }
      // Under both boxes, outside either label: the footer and its two links.
      const note = form.getByText(SMS_OPTIN.footer, { exact: true });
      await expect(note).toBeVisible();
      expect((await note.boundingBox())!.y).toBeGreaterThan((await labels[1]!.boundingBox())!.y);
      await expect(form.getByRole('link', { name: 'Privacy Policy', exact: true })).toHaveAttribute('href', 'https://www.amplifiedimpact.io/privacy');
      await expect(form.getByRole('link', { name: 'Terms', exact: true })).toHaveAttribute('href', 'https://www.amplifiedimpact.io/terms');
      await expect(form.getByRole('link')).toHaveCount(2);
      await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
      await expectAccessible(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      if (width < 768) {
        // Phone-sized targets: the number, Save, and each box's label (the box's own target).
        for (const el of [phone, page.getByRole('button', { name: 'Save' }), ...labels]) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      if (SHOTS) {
        await profile(page).scrollIntoViewIfNeeded();
        await profile(page).screenshot({ path: shot(`form-${label}`), animations: 'disabled' });
      }
      await page.context().close();
    });

    test(`opting in to both: what is sent, and the confirmation (${label})`, async ({ browser }) => {
      const { page, saves } = await open(browser, width);
      await page.getByLabel('Mobile number (optional)').fill('801-555-0134');
      await page.getByRole('checkbox', { name: SMS_OPTIN.program }).check();
      await page.getByRole('checkbox', { name: SMS_OPTIN.marketing }).check();
      await page.getByRole('button', { name: 'Save' }).click();
      const status = page.locator('form[data-sms-optin] [role="status"]');
      await expect(status).toHaveText(
        'Saved. You’re opted in to reminders and updates at (801) 555-0134 since Dec 4, 2026. You’re opted in to offers and promotions at (801) 555-0134 since Dec 4, 2026. Reply STOP to any text to opt out.',
      );
      expect(saves).toHaveLength(1);
      expect(saves[0]).toMatchObject({ phone: '801-555-0134', consent: true, marketing: true, version: SMS_OPTIN.version });
      expect(String(saves[0]!.sourceUrl)).toContain('/learn/account');
      await expect(page.getByLabel('Mobile number (optional)')).toHaveValue('(801) 555-0134');
      await expect(page.getByRole('checkbox', { name: SMS_OPTIN.program })).toBeChecked();
      await expect(page.getByRole('checkbox', { name: SMS_OPTIN.marketing })).toBeChecked();
      await expectAccessible(page);
      if (SHOTS) {
        await profile(page).scrollIntoViewIfNeeded();
        await profile(page).screenshot({ path: shot(`submitted-${label}`), animations: 'disabled' });
      }
      await page.context().close();
    });

    test(`box 2 alone is saved as such (${label})`, async ({ browser }) => {
      const { page, saves } = await open(browser, width);
      await page.getByLabel('Mobile number (optional)').fill('801-555-0134');
      await page.getByRole('checkbox', { name: SMS_OPTIN.marketing }).check();
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(page.locator('form[data-sms-optin] [role="status"]')).toHaveText(
        'Saved. You’re opted in to offers and promotions at (801) 555-0134 since Dec 4, 2026. Reply STOP to any text to opt out.',
      );
      expect(saves[0]).toMatchObject({ phone: '801-555-0134', consent: false, marketing: true, version: SMS_OPTIN.version });
      await expect(page.getByRole('checkbox', { name: SMS_OPTIN.program })).not.toBeChecked();
      await page.context().close();
    });
  });
}
