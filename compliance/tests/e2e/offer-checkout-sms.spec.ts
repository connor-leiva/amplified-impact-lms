import { test, expect, type Browser, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { APP_BASE } from '../../lib/prepare';
import { expectAccessible } from '../../lib/a11y';
// The page's words and the consent words (D-288, D-289). `compliance/` can't resolve `@ai/core`, so these are relative.
import {
  CART_OPTION_NAMES,
  CHECKOUT_FIELDS,
  CHECKOUT_IDS,
  CHECKOUT_WORDS,
  SKILL_OPTION_NAME,
  pickCheckoutVariant,
  skillPickNote,
} from '../../../packages/core/src/offer-checkout';
import type { CheckoutCart } from '../../../packages/core/src/offer-checkout';
import { CARTS, PLAN_NAMES, TOKEN_PATTERN } from '../../../packages/core/src/offer';
import { SMS_OPTIN } from '../../../packages/core/src/sms-consent';

/**
 * D-288, D-289: the pre-checkout page, in front of every Stripe Payment Link and the $37 skill. The page is the fixture
 * build's `offer-checkout.html`, filled the way the API fills it on `GET /offer/checkout?cart=…` (that product's words
 * kept, `pickCheckoutVariant`, then the cart and empty fields; for the skill its name and, sold through the stopgap
 * Payment Link, the line that says to pick it there: `apps/api/test/offer.test.ts` and `skill-purchase.test.ts` cover
 * the API's own fill, its refusals and its CSP). Its plain form post to `/api/offer/checkout` is answered here as the
 * API answers a valid one, a 303 to the product's Payment Link with `client_reference_id` and `prefilled_email`. The
 * link is a stand-in on the preview's own origin, never Stripe's: Playwright does not route the target of a redirect
 * it fulfilled, so a stand-in on `buy.stripe.com` would be a real request. Nothing reaches Stripe, and nothing is bought.
 *
 *   form       each layout (one per product): one heading, the product line, name and email required; an optional
 *              number and exactly two consent boxes, both unchecked and never required, reminders first, each with
 *              Connor's words in full, and under both "See our Privacy Policy and Terms." with both linked; no
 *              script; accessible; nothing scrolls sideways; phone-sized targets.
 *   paying     both boxes and a number, submitted: what is posted, and the Payment Link it goes on to.
 *   no box     no number and no box: posted as such, and still sent on to the Payment Link.
 *
 * `SMS_OPTIN_SHOTS=1` also writes the campaign review's screenshots (each layout's blank form, unchecked, at a desk
 * and on a phone) to docs/sms/optin/checkout-<layout>-form-<desktop|mobile>.png. Off by default, so a test run never
 * writes into the repository.
 */

const SHOTS = process.env.SMS_OPTIN_SHOTS === '1';
const shot = (name: string) => fileURLToPath(new URL(`../../../docs/sms/optin/${name}.png`, import.meta.url));

/** A skill sold through the page, as the API names it (its page, and its title in the catalog). */
const SKILL = { page: 'listing-description-writer', title: 'Listing Description Writer' };

/** Every distinct layout: one per product (a plan's carts share its words; each cart names its own option). */
const LAYOUTS: readonly { layout: string; cart: CheckoutCart; url: string }[] = [
  { layout: 'accelerator', cart: 'cohort-full', url: '/offer/checkout?cart=cohort-full' },
  { layout: 'insiders', cart: 'insiders-year', url: '/offer/checkout?cart=insiders-year' },
  { layout: 'insiders-agents', cart: 'insiders-agent-monthly', url: '/offer/checkout?cart=insiders-agent-monthly' },
  { layout: 'team-plan', cart: 'agents-upto15', url: '/offer/checkout?cart=agents-upto15' },
  { layout: 'agent-plan', cart: 'agent-monthly', url: '/offer/checkout?cart=agent-monthly' },
  { layout: 'skill', cart: 'skill', url: `/offer/checkout?cart=skill&skill=${SKILL.page}` },
];

/** A stand-in for the product's Payment Link, on the preview's own origin, so following it never leaves this machine. */
const stubLink = (cart: CheckoutCart) => `${APP_BASE}/__payment-link-stand-in/${cart}`;
const REF = 'pck_0123456789abcdef0123456789abcdef';

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const urlPattern = (url: string) => new RegExp(`${url.replace(/[.?&]/g, (c) => `\\${c}`)}$`);

/** The product line the page shows: the plan's name and the cart's option, or the skill's name and "One Skill". */
const productLine = (cart: CheckoutCart): [string, string] =>
  cart === 'skill' ? [SKILL.title, SKILL_OPTION_NAME] : [PLAN_NAMES[CARTS[cart].plan], CART_OPTION_NAMES[cart]];

interface Opened {
  page: Page;
  posts: URLSearchParams[];
  stripe: string[];
}

async function open(browser: Browser, width: number, cart: CheckoutCart, url: string): Promise<Opened> {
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
  // As the API answers GET /offer/checkout on a first visit: that product's words, the cart, empty fields.
  await page.route(urlPattern(url), async (r) => {
    const template = await (await r.fetch({ url: `${APP_BASE}/offer-checkout.html` })).text();
    const skill = cart === 'skill';
    const values: Record<string, string> = {
      'checkout-cart': cart,
      'checkout-skill': skill ? SKILL.page : '',
      'checkout-item': skill ? SKILL.title : '',
      // The stopgap Payment Link (guest checkout off): the page says which skill to pick there.
      'checkout-skill-note': skill ? ` ${skillPickNote(SKILL.title)}` : '',
    };
    const body = pickCheckoutVariant(template, cart).replace(TOKEN_PATTERN, (_m, name: string) => esc(values[name] ?? ''));
    return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
  });
  // As the API answers a valid post: recorded, then a 303 to the Payment Link with the reference and the email.
  await page.route('**/api/offer/checkout', async (r) => {
    const form = new URLSearchParams(r.request().postData() ?? '');
    posts.push(form);
    const to = new URL(stubLink(cart));
    to.searchParams.set('client_reference_id', REF);
    to.searchParams.set('prefilled_email', form.get(CHECKOUT_FIELDS.email) ?? '');
    return r.fulfill({ status: 303, headers: { location: to.toString() } });
  });
  // Belt and braces: anything the page itself asks of Stripe is refused, and counted (the tests expect none).
  await page.route(/^https:\/\/([a-z0-9-]+\.)*stripe\.com\//, (r) => {
    stripe.push(r.request().url());
    return r.abort();
  });
  await page.goto(`${APP_BASE}${url}`);
  await page.locator(`#${CHECKOUT_IDS.form}`).waitFor();
  return { page, posts, stripe };
}

for (const [label, width] of [
  ['desktop', 1440],
  ['mobile', 390],
] as const) {
  test.describe(`Pre-checkout, SMS opt-in, every layout (D-288, D-289) at ${width} @g9`, () => {
    for (const { layout, cart, url } of LAYOUTS) {
      test(`the ${layout} form: one product, name and email, optional number, two unchecked boxes, the words and both links (${label})`, async ({ browser }) => {
        const { page } = await open(browser, width, cart, url);
        // One product's words: one heading, one intro, one product line, nothing of another product's.
        await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
        await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('');
        await expect(page.locator('.lede')).toHaveCount(1);
        expect(await page.title()).toMatch(/ \| Amplified Impact$/);
        const [name, option] = productLine(cart);
        await expect(page.locator('.co-plan-name')).toHaveText(name);
        await expect(page.locator('.co-plan-option')).toHaveText(option);
        if (cart === 'skill') await expect(page.locator('.lede')).toContainText(skillPickNote(SKILL.title));
        const form = page.locator(`#${CHECKOUT_IDS.form}`);
        await expect(form).toHaveAttribute('action', '/api/offer/checkout');
        await expect(form).toHaveAttribute('method', 'post');
        await expect(form.locator(`input[name="${CHECKOUT_FIELDS.cart}"]`)).toHaveValue(cart);
        await expect(form.locator(`input[name="${CHECKOUT_FIELDS.skill}"]`)).toHaveCount(cart === 'skill' ? 1 : 0);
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
        // No script: a plain form, so the page works with JavaScript off. No link anywhere on it goes to Stripe.
        expect(await page.locator('script').count()).toBe(0);
        await expect(page.locator('a[href*="stripe.com"]')).toHaveCount(0);
        await expectAccessible(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
        if (width < 768) {
          for (const el of [form.getByLabel(CHECKOUT_WORDS.name), phone, form.getByRole('button', { name: CHECKOUT_WORDS.submit })]) {
            expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
          }
          for (const id of [CHECKOUT_IDS.program, CHECKOUT_IDS.marketing]) expect((await form.locator(`#${id}`).boundingBox())!.height).toBeGreaterThanOrEqual(24);
        }
        if (SHOTS) await page.locator('section.co').screenshot({ path: shot(`checkout-${layout}-form-${label}`), animations: 'disabled' });
        await page.context().close();
      });
    }

    for (const { layout, cart, url } of LAYOUTS.filter((l) => l.layout === 'accelerator' || l.layout === 'skill')) {
      test(`paying for the ${layout} with both boxes and a number: what is posted, and the Payment Link it goes on to (${label})`, async ({ browser }) => {
        const { page, posts, stripe } = await open(browser, width, cart, url);
        const form = page.locator(`#${CHECKOUT_IDS.form}`);
        await form.getByLabel(CHECKOUT_WORDS.name).fill('Sam Rivera');
        await form.getByLabel(CHECKOUT_WORDS.email, { exact: true }).fill('sam@example.com');
        await form.getByLabel(CHECKOUT_WORDS.phone).fill('801-555-0134');
        await form.locator(`#${CHECKOUT_IDS.program}`).check();
        await form.locator(`#${CHECKOUT_IDS.marketing}`).check();
        await expectAccessible(page);
        await form.getByRole('button', { name: CHECKOUT_WORDS.submit }).click();
        await page.waitForURL((u) => u.href.startsWith(stubLink(cart)), { waitUntil: 'commit' });
        expect(posts).toHaveLength(1);
        expect(Object.fromEntries(posts[0]!)).toEqual({
          [CHECKOUT_FIELDS.honeypot]: '',
          [CHECKOUT_FIELDS.cart]: cart,
          ...(cart === 'skill' ? { [CHECKOUT_FIELDS.skill]: SKILL.page } : {}),
          [CHECKOUT_FIELDS.version]: SMS_OPTIN.version,
          [CHECKOUT_FIELDS.name]: 'Sam Rivera',
          [CHECKOUT_FIELDS.email]: 'sam@example.com',
          [CHECKOUT_FIELDS.phone]: '801-555-0134',
          [CHECKOUT_FIELDS.program]: 'on',
          [CHECKOUT_FIELDS.marketing]: 'on',
        });
        const to = new URL(page.url());
        expect(`${to.origin}${to.pathname}`).toBe(stubLink(cart));
        expect(to.searchParams.get('client_reference_id')).toBe(REF);
        expect(to.searchParams.get('prefilled_email')).toBe('sam@example.com');
        expect(stripe).toEqual([]);
        await page.context().close();
      });
    }

    test(`paying with no number and no box: posted as such, and still sent on to pay (${label})`, async ({ browser }) => {
      const { page, posts, stripe } = await open(browser, width, 'insiders-agent-monthly', '/offer/checkout?cart=insiders-agent-monthly');
      const form = page.locator(`#${CHECKOUT_IDS.form}`);
      await form.getByLabel(CHECKOUT_WORDS.name).fill('Ana Lopez');
      await form.getByLabel(CHECKOUT_WORDS.email, { exact: true }).fill('ana@example.com');
      await form.getByRole('button', { name: CHECKOUT_WORDS.submit }).click();
      await page.waitForURL((u) => u.href.startsWith(stubLink('insiders-agent-monthly')), { waitUntil: 'commit' });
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
