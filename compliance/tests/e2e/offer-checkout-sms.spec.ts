import { test, expect, type Browser, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { APP_BASE } from '../../lib/prepare';
import { expectAccessible } from '../../lib/a11y';
// The page's words and the consent words (D-288). `compliance/` can't resolve `@ai/core`, so these are relative.
import { CHECKOUT_FIELDS, CHECKOUT_IDS, CHECKOUT_OPTIONS, CHECKOUT_WORDS } from '../../../packages/core/src/offer-checkout';
import { TOKEN_PATTERN } from '../../../packages/core/src/offer';
import { SMS_OPTIN } from '../../../packages/core/src/sms-consent';

/**
 * D-288: the AI Accelerator's pre-checkout page, in front of each of its two Stripe Payment Links. The page is the
 * fixture build's `offer-checkout.html`, filled the way the API fills it on `GET /offer/checkout?cart=…` (the cart
 * and empty fields: `apps/api/test/offer.test.ts` covers the API's own fill, its refusals and its CSP). Its plain
 * form post to `/api/offer/checkout` is answered here as the API answers a valid one, a 303 to the cart's Payment
 * Link with `client_reference_id` and `prefilled_email`. The link is a stand-in on the preview's own origin, never
 * Stripe's: Playwright does not route the target of a redirect it fulfilled, so a stand-in on `buy.stripe.com` would
 * be a real request. Nothing reaches Stripe, and nothing is bought.
 *
 *   form       name and email required; an optional number and exactly two consent boxes, both unchecked and never
 *              required, reminders first, each with Connor's words in full, and under both "See our Privacy Policy
 *              and Terms." with both linked; no script; accessible; nothing scrolls sideways; phone-sized targets.
 *   paying     both boxes and a number, submitted: what is posted, and the Payment Link it goes on to.
 *   no box     no number and no box: posted as such, and still sent on to the Payment Link.
 *
 * `SMS_OPTIN_SHOTS=1` also writes the campaign review's screenshots (the blank form, and the form as submitted with
 * both boxes ticked, at a desk and on a phone) to docs/sms/optin/accelerator-checkout-*.png. Off by default, so a
 * test run never writes into the repository.
 */

const SHOTS = process.env.SMS_OPTIN_SHOTS === '1';
const shot = (name: string) => fileURLToPath(new URL(`../../../docs/sms/optin/accelerator-checkout-${name}.png`, import.meta.url));

/** A stand-in for the cart's Payment Link, on the preview's own origin, so following it never leaves this machine. */
const STUB_LINK = `${APP_BASE}/__payment-link-stand-in/cohort-full`;
const REF = 'pck_0123456789abcdef0123456789abcdef';

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface Opened {
  page: Page;
  posts: URLSearchParams[];
  stripe: string[];
}

async function open(browser: Browser, width: number): Promise<Opened> {
  const phone = width < 768;
  const ctx = await browser.newContext({
    viewport: { width, height: SHOTS ? 2000 : phone ? 844 : 900 },
    deviceScaleFactor: SHOTS ? 2 : 1,
    ...(phone ? { isMobile: true, hasTouch: true } : {}),
    timezoneId: 'America/Denver',
  });
  const page = await ctx.newPage();
  const posts: URLSearchParams[] = [];
  const stripe: string[] = [];
  // As the API answers GET /offer/checkout?cart=cohort-full on a first visit: the cart, its name, empty fields.
  await page.route(/\/offer\/checkout\?cart=cohort-full$/, async (r) => {
    const template = await (await r.fetch({ url: `${APP_BASE}/offer-checkout.html` })).text();
    const values: Record<string, string> = { 'checkout-cart': 'cohort-full', 'checkout-option': CHECKOUT_OPTIONS['cohort-full'] };
    const body = template.replace(TOKEN_PATTERN, (_m, name: string) => esc(values[name] ?? ''));
    return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
  });
  // As the API answers a valid post: recorded, then a 303 to the Payment Link with the reference and the email.
  await page.route('**/api/offer/checkout', async (r) => {
    const form = new URLSearchParams(r.request().postData() ?? '');
    posts.push(form);
    const to = new URL(STUB_LINK);
    to.searchParams.set('client_reference_id', REF);
    to.searchParams.set('prefilled_email', form.get(CHECKOUT_FIELDS.email) ?? '');
    return r.fulfill({ status: 303, headers: { location: to.toString() } });
  });
  // Belt and braces: anything the page itself asks of Stripe is refused, and counted (the tests expect none).
  await page.route(/^https:\/\/([a-z0-9-]+\.)*stripe\.com\//, (r) => {
    stripe.push(r.request().url());
    return r.abort();
  });
  await page.goto(`${APP_BASE}/offer/checkout?cart=cohort-full`);
  await page.locator(`#${CHECKOUT_IDS.form}`).waitFor();
  return { page, posts, stripe };
}

for (const [label, width] of [
  ['desktop', 1440],
  ['mobile', 390],
] as const) {
  test.describe(`AI Accelerator pre-checkout, SMS opt-in (D-288) at ${width} @g9`, () => {
    test(`the form: name and email, optional number, two unchecked boxes in order, the words and both links (${label})`, async ({ browser }) => {
      const { page } = await open(browser, width);
      await expect(page).toHaveTitle(CHECKOUT_WORDS.title);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(CHECKOUT_WORDS.heading);
      await expect(page.locator('.co-plan-option')).toHaveText('Paid in Full');
      const form = page.locator(`#${CHECKOUT_IDS.form}`);
      await expect(form).toHaveAttribute('action', '/api/offer/checkout');
      await expect(form).toHaveAttribute('method', 'post');
      await expect(form.locator(`input[name="${CHECKOUT_FIELDS.cart}"]`)).toHaveValue('cohort-full');
      await expect(form.locator(`input[name="${CHECKOUT_FIELDS.version}"]`)).toHaveValue(SMS_OPTIN.version);
      await expect(form.getByLabel(CHECKOUT_WORDS.name)).toHaveAttribute('required', '');
      await expect(form.getByLabel(CHECKOUT_WORDS.email, { exact: true })).toHaveAttribute('required', '');
      const phone = form.getByLabel(CHECKOUT_WORDS.phone);
      await expect(phone).toBeVisible();
      await expect(phone).toHaveValue('');
      await expect(phone).not.toHaveAttribute('required', /.*/);
      // Exactly two boxes, the consents' own: reminders first, then offers. Unchecked, never required.
      const boxes = form.getByRole('checkbox');
      await expect(boxes).toHaveCount(2);
      await expect(boxes.nth(0)).toHaveAccessibleName(SMS_OPTIN.program);
      await expect(boxes.nth(1)).toHaveAccessibleName(SMS_OPTIN.marketing);
      for (const [id, words] of [
        [CHECKOUT_IDS.program, SMS_OPTIN.program],
        [CHECKOUT_IDS.marketing, SMS_OPTIN.marketing],
      ] as const) {
        const box = form.locator(`#${id}`);
        await expect(box).not.toBeChecked();
        await expect(box).not.toHaveAttribute('required', /.*/);
        const text = form.locator(`label[for="${id}"]`);
        await expect(text).toHaveText(words);
        await expect(text).toBeVisible();
        await expect(text.getByRole('link')).toHaveCount(0);
      }
      const note = form.locator('.co-sms-note');
      await expect(note).toHaveText(SMS_OPTIN.footer);
      await expect(note.getByRole('link', { name: 'Privacy Policy', exact: true })).toHaveAttribute('href', 'https://www.amplifiedimpact.io/privacy');
      await expect(note.getByRole('link', { name: 'Terms', exact: true })).toHaveAttribute('href', 'https://www.amplifiedimpact.io/terms');
      await expect(note.getByRole('link')).toHaveCount(2);
      expect((await note.boundingBox())!.y).toBeGreaterThan((await form.locator(`#${CHECKOUT_IDS.marketing}`).boundingBox())!.y);
      await expect(form.locator('.co-note')).toHaveText(CHECKOUT_WORDS.note);
      // The alert is there, and empty, until the API refuses something.
      await expect(form.locator(`#${CHECKOUT_IDS.error}`)).toHaveText('');
      await expect(form.getByRole('button', { name: CHECKOUT_WORDS.submit })).toBeVisible();
      // No script: a plain form, so the page works with JavaScript off.
      expect(await page.locator('script').count()).toBe(0);
      await expectAccessible(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      if (width < 768) {
        for (const el of [form.getByLabel(CHECKOUT_WORDS.name), phone, form.getByRole('button', { name: CHECKOUT_WORDS.submit })]) {
          expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
        for (const id of [CHECKOUT_IDS.program, CHECKOUT_IDS.marketing]) expect((await form.locator(`#${id}`).boundingBox())!.height).toBeGreaterThanOrEqual(24);
      }
      if (SHOTS) await page.locator('section.co').screenshot({ path: shot(`form-${label}`), animations: 'disabled' });
      await page.context().close();
    });

    test(`paying with both boxes and a number: what is posted, and the Payment Link it goes on to (${label})`, async ({ browser }) => {
      const { page, posts, stripe } = await open(browser, width);
      const form = page.locator(`#${CHECKOUT_IDS.form}`);
      await form.getByLabel(CHECKOUT_WORDS.name).fill('Sam Rivera');
      await form.getByLabel(CHECKOUT_WORDS.email, { exact: true }).fill('sam@example.com');
      await form.getByLabel(CHECKOUT_WORDS.phone).fill('801-555-0134');
      await form.locator(`#${CHECKOUT_IDS.program}`).check();
      await form.locator(`#${CHECKOUT_IDS.marketing}`).check();
      await expectAccessible(page);
      // The form as it is submitted: the next page is Stripe's own checkout, which this never opens.
      if (SHOTS) await page.locator('section.co').screenshot({ path: shot(`submitted-${label}`), animations: 'disabled' });
      await form.getByRole('button', { name: CHECKOUT_WORDS.submit }).click();
      await page.waitForURL((u) => u.href.startsWith(STUB_LINK), { waitUntil: 'commit' });
      expect(posts).toHaveLength(1);
      expect(Object.fromEntries(posts[0]!)).toEqual({
        [CHECKOUT_FIELDS.honeypot]: '',
        [CHECKOUT_FIELDS.cart]: 'cohort-full',
        [CHECKOUT_FIELDS.version]: SMS_OPTIN.version,
        [CHECKOUT_FIELDS.name]: 'Sam Rivera',
        [CHECKOUT_FIELDS.email]: 'sam@example.com',
        [CHECKOUT_FIELDS.phone]: '801-555-0134',
        [CHECKOUT_FIELDS.program]: 'on',
        [CHECKOUT_FIELDS.marketing]: 'on',
      });
      const to = new URL(page.url());
      expect(`${to.origin}${to.pathname}`).toBe(STUB_LINK);
      expect(to.searchParams.get('client_reference_id')).toBe(REF);
      expect(to.searchParams.get('prefilled_email')).toBe('sam@example.com');
      expect(stripe).toEqual([]);
      await page.context().close();
    });

    test(`paying with no number and no box: posted as such, and still sent on to pay (${label})`, async ({ browser }) => {
      const { page, posts, stripe } = await open(browser, width);
      const form = page.locator(`#${CHECKOUT_IDS.form}`);
      await form.getByLabel(CHECKOUT_WORDS.name).fill('Ana Lopez');
      await form.getByLabel(CHECKOUT_WORDS.email, { exact: true }).fill('ana@example.com');
      await form.getByRole('button', { name: CHECKOUT_WORDS.submit }).click();
      await page.waitForURL((u) => u.href.startsWith(STUB_LINK), { waitUntil: 'commit' });
      expect(posts).toHaveLength(1);
      const sent = Object.fromEntries(posts[0]!);
      expect(sent).toMatchObject({ [CHECKOUT_FIELDS.name]: 'Ana Lopez', [CHECKOUT_FIELDS.email]: 'ana@example.com', [CHECKOUT_FIELDS.phone]: '' });
      // An unchecked box is not posted at all.
      expect(sent).not.toHaveProperty(CHECKOUT_FIELDS.program);
      expect(sent).not.toHaveProperty(CHECKOUT_FIELDS.marketing);
      expect(new URL(page.url()).searchParams.get('prefilled_email')).toBe('ana@example.com');
      expect(stripe).toEqual([]);
      await page.context().close();
    });
  });
}
