import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARTS, PLAN_NAMES } from '@ai/core/offer';
import {
  CART_OPTION_NAMES,
  CHECKOUT_CARTS,
  CHECKOUT_FIELDS,
  CHECKOUT_IDS,
  CHECKOUT_POST_PATH,
  CHECKOUT_TOKENS,
  CHECKOUT_WORDS,
  SKILL_OPTION_NAME,
  checkoutHref,
  isCheckoutRef,
  pickCheckoutVariant,
} from '@ai/core/offer-checkout';
import type { CheckoutCart } from '@ai/core/offer-checkout';
import { SMS_OPTIN } from '@ai/core/sms-consent';
import { CHECKOUT_COPY, checkoutCopy } from './checkout-content';
import { renderCheckoutBody, renderCheckoutHead } from './render';
import { OFFER_HTML } from './vite-plugin';

// D-288, D-289: the pre-checkout page in front of every Payment Link and the $37 skill, as the build renders it and
// as the API keeps one product's words of it (`pickCheckoutVariant`; the API fills its `%%tokens%%`, and
// `apps/api/test/offer.test.ts` serves it and takes its post).

const HERE = dirname(fileURLToPath(import.meta.url));
const BUILT = `<!doctype html><html lang="en"><head>${renderCheckoutHead()}</head><body>${renderCheckoutBody()}</body></html>`;
const pageFor = (cart: CheckoutCart): Document => new DOMParser().parseFromString(pickCheckoutVariant(BUILT, cart), 'text/html');
const doc = pageFor('cohort-full');
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const form = doc.getElementById(CHECKOUT_IDS.form) as HTMLFormElement;

/** Title Case as the site writes it: every word capitalised but these, unless first. */
const SMALL = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
const titleCase = (s: string): boolean =>
  s
    .replace(/[!|]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .every((w, i) => (i > 0 && SMALL.has(w)) || /^[A-Z“"]/.test(w));

describe('/offer/checkout (D-288, D-289)', () => {
  it('is built from its own shell by the offer plugin, with no script, kept out of search', () => {
    expect(OFFER_HTML).toContain('offer-checkout.html');
    const shell = readFileSync(resolve(HERE, '../../offer-checkout.html'), 'utf8');
    expect(shell).toContain('<!--checkout:head-->');
    expect(shell).toContain('<!--checkout:body-->');
    expect(shell).not.toMatch(/<script/);
    expect(renderCheckoutBody()).not.toMatch(/<script/);
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    expect(text(doc.querySelector('h1'))).toBe('Let’s Lock In Your Seat!');
    expect(doc.querySelector('[data-brand-slot]')).not.toBeNull();
    expect(doc.querySelector('main')).not.toBeNull();
  });

  it('posts as a plain form, under /api/ where the rate limit applies: name and email required, nothing else', () => {
    expect(form.getAttribute('method')).toBe('post');
    expect(form.getAttribute('action')).toBe(CHECKOUT_POST_PATH);
    expect(CHECKOUT_POST_PATH).toBe('/api/offer/checkout');
    expect(form.hasAttribute('novalidate')).toBe(false);
    const required = [...form.querySelectorAll('[required]')].map((el) => el.getAttribute('name'));
    expect(required).toEqual([CHECKOUT_FIELDS.name, CHECKOUT_FIELDS.email]);
    const label = (id: string) => text(doc.querySelector(`label[for="${id}"]`));
    expect(label(CHECKOUT_IDS.name)).toBe('Full Name');
    expect(label(CHECKOUT_IDS.email)).toBe('Email');
    expect(label(CHECKOUT_IDS.phone)).toBe('Mobile number (optional)');
    const phone = doc.getElementById(CHECKOUT_IDS.phone)!;
    expect(phone.getAttribute('type')).toBe('tel');
    expect(phone.hasAttribute('required')).toBe(false);
    expect(text(form.querySelector('button[type="submit"]'))).toBe('Take Me to Checkout');
    expect(text(form.querySelector('.co-note'))).toBe(CHECKOUT_WORDS.note);
  });

  it('shows the two boxes, reminders first, unchecked and optional, with the line and its two links under them', () => {
    const boxes = [...form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes.map((b) => b.name)).toEqual([CHECKOUT_FIELDS.program, CHECKOUT_FIELDS.marketing]);
    for (const b of boxes) {
      expect(b.hasAttribute('checked')).toBe(false);
      expect(b.hasAttribute('required')).toBe(false);
    }
    expect(boxes.map((b) => text(doc.querySelector(`label[for="${b.id}"]`)))).toEqual([
      'Yes, text me session reminders, replay links, and program updates from Amplified Impact at the number provided. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase.',
      'Yes, also text me occasional offers and promotions from Amplified Impact. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out. Consent is not a condition of purchase.',
    ]);
    const note = form.querySelector('.co-sms-note')!;
    expect(text(note)).toBe('See our Privacy Policy and Terms.');
    expect([...note.querySelectorAll('a')].map((a) => [text(a), a.getAttribute('href')])).toEqual([
      ['Privacy Policy', 'https://www.amplifiedimpact.io/privacy'],
      ['Terms', 'https://www.amplifiedimpact.io/terms'],
    ]);
    // The links are outside both labels: following one never ticks a box.
    expect(note.closest('label')).toBeNull();
    expect((form.querySelector(`input[name="${CHECKOUT_FIELDS.version}"]`) as HTMLInputElement).value).toBe(SMS_OPTIN.version);
  });

  it('leaves the cart, the values and the error to the API as tokens, and the error empty (hidden) by default', () => {
    expect((form.querySelector(`input[name="${CHECKOUT_FIELDS.cart}"]`) as HTMLInputElement).getAttribute('value')).toBe(CHECKOUT_TOKENS.cart);
    for (const [id, token] of [
      [CHECKOUT_IDS.name, CHECKOUT_TOKENS.name],
      [CHECKOUT_IDS.email, CHECKOUT_TOKENS.email],
      [CHECKOUT_IDS.phone, CHECKOUT_TOKENS.phone],
    ] as const)
      expect(doc.getElementById(id)!.getAttribute('value')).toBe(token);
    const alert = doc.getElementById(CHECKOUT_IDS.error)!;
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toBe(CHECKOUT_TOKENS.error);
    const css = readFileSync(resolve(HERE, 'offer.css'), 'utf8');
    expect(css).toMatch(/\.co-error:empty \{\s*display: none;/);
  });

  it('names every cart it sells and a reference that is never an order id', () => {
    expect(checkoutHref('cohort-full')).toBe('/offer/checkout?cart=cohort-full');
    expect(checkoutHref('insiders-agent-monthly')).toBe('/offer/checkout?cart=insiders-agent-monthly');
    expect(isCheckoutRef('pck_0123')).toBe(true);
    expect(isCheckoutRef('ord123')).toBe(false);
    expect(isCheckoutRef(null)).toBe(false);
  });
});

describe('one page, every product (D-289)', () => {
  it('holds every product’s words, and the API keeps exactly one product’s: one title, description, heading and intro', () => {
    for (const cart of CHECKOUT_CARTS) {
      expect(BUILT, cart).toContain(`<!--co:${cart}-->`);
      const page = pageFor(cart);
      const copy = checkoutCopy(cart);
      expect(page.querySelectorAll('title'), cart).toHaveLength(1);
      expect(page.title, cart).toBe(copy.title);
      expect(page.querySelectorAll('meta[name="description"]'), cart).toHaveLength(1);
      expect(page.querySelector('meta[name="description"]')?.getAttribute('content'), cart).toBe(copy.description);
      expect(page.querySelectorAll('h1'), cart).toHaveLength(1);
      expect(text(page.querySelector('h1')), cart).toBe(copy.heading);
      expect(page.querySelectorAll('.lede'), cart).toHaveLength(1);
      expect(page.querySelectorAll('.co-plan'), cart).toHaveLength(1);
      expect(page.documentElement.outerHTML, cart).not.toContain('<!--co:');
      // The same form on every product's page.
      expect(text(page.querySelector('button[type="submit"]')), cart).toBe(CHECKOUT_WORDS.submit);
      expect(page.querySelectorAll('input[type="checkbox"]'), cart).toHaveLength(2);
    }
  });

  it('names each cart’s plan and option, as the analytics tag reports them', () => {
    for (const cart of CHECKOUT_CARTS) {
      if (cart === 'skill') continue;
      const page = pageFor(cart);
      expect(text(page.querySelector('.co-plan-name')), cart).toBe(PLAN_NAMES[CARTS[cart].plan]);
      expect(text(page.querySelector('.co-plan-option')), cart).toBe(CART_OPTION_NAMES[cart]);
      expect(page.querySelector(`input[name="${CHECKOUT_FIELDS.skill}"]`), cart).toBeNull();
      expect(text(page.querySelector('.lede')), cart).toBe(checkoutCopy(cart).lede);
    }
  });

  it('leaves the skill’s name, its page and the stopgap’s pick-it line to the API, on the skill’s page alone', () => {
    const page = pageFor('skill');
    expect(text(page.querySelector('.co-plan-name'))).toBe(CHECKOUT_TOKENS.item);
    expect(text(page.querySelector('.co-plan-option'))).toBe(SKILL_OPTION_NAME);
    expect(page.querySelector(`input[name="${CHECKOUT_FIELDS.skill}"]`)?.getAttribute('value')).toBe(CHECKOUT_TOKENS.skill);
    expect(page.querySelector('.lede')?.textContent).toBe(`${CHECKOUT_COPY.skill.lede}${CHECKOUT_TOKENS.skillNote}`);
    expect(page.querySelector(`input[name="${CHECKOUT_FIELDS.cart}"]`)?.getAttribute('value')).toBe(CHECKOUT_TOKENS.cart);
  });

  it('writes in Connor’s voice by the learner-copy rules: Title Case headings and titles, no em dashes, no numbers', () => {
    for (const [product, copy] of Object.entries(CHECKOUT_COPY)) {
      expect(titleCase(copy.heading), `${product}: ${copy.heading}`).toBe(true);
      expect(titleCase(copy.title), `${product}: ${copy.title}`).toBe(true);
      for (const line of Object.values(copy)) {
        expect(line, product).not.toMatch(/[—–]/);
        expect(line, product).not.toMatch(/\d|\$/);
      }
      // Not the words Connor called generic.
      expect(copy.lede, product).not.toMatch(/Tell us who/);
    }
  });
});
