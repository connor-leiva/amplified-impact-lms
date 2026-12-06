import { describe, expect, it } from 'vitest';
import { CART_IDS } from './offer';
import {
  CART_OPTION_NAMES,
  CHECKOUT_CARTS,
  CHECKOUT_PATH,
  CHECKOUT_WORDS,
  buyHref,
  checkoutHref,
  checkoutVariant,
  isCheckoutCart,
  isCheckoutRef,
  isPlanCart,
  pickCheckoutVariant,
  skillCheckoutHref,
  skillPickNote,
} from './offer-checkout';

describe('the pre-checkout page in front of every Payment Link (D-288, D-289)', () => {
  it('sells every cart, then the $37 skill', () => {
    expect(CHECKOUT_CARTS).toEqual([...CART_IDS, 'skill']);
    for (const cart of CART_IDS) {
      expect(isCheckoutCart(cart)).toBe(true);
      expect(isPlanCart(cart)).toBe(true);
      expect(CART_OPTION_NAMES[cart]).not.toBe('');
    }
    expect(isCheckoutCart('skill')).toBe(true);
    expect(isPlanCart('skill')).toBe(false);
    expect(isCheckoutCart('library')).toBe(false);
    expect(isCheckoutCart('')).toBe(false);
  });

  it('gives each cart and each skill its own address on the page', () => {
    expect(checkoutHref('insiders-monthly')).toBe(`${CHECKOUT_PATH}?cart=insiders-monthly`);
    expect(skillCheckoutHref('listing-description-writer')).toBe(`${CHECKOUT_PATH}?cart=skill&skill=listing-description-writer`);
    expect(skillCheckoutHref('a b&c')).toBe(`${CHECKOUT_PATH}?cart=skill&skill=a%20b%26c`);
  });

  it('points a buy button at the page while the cart has an https link, and never at the link itself', () => {
    for (const cart of CART_IDS) {
      const link = `https://buy.stripe.com/test_${cart}`;
      expect(buyHref(cart, link)).toBe(checkoutHref(cart));
      expect(buyHref(cart, link)).not.toContain('stripe.com');
    }
    expect(buyHref('insiders-year', null)).toBeNull();
    expect(buyHref('insiders-year', undefined)).toBeNull();
    expect(buyHref('insiders-year', '')).toBeNull();
    expect(buyHref('insiders-year', 'http://buy.stripe.com/x')).toBeNull();
    expect(buyHref('insiders-year', 'javascript:alert(1)')).toBeNull();
    // Not a cart the page sells: no button.
    expect(buyHref('skill', 'https://buy.stripe.com/x')).toBeNull();
    expect(buyHref('nope', 'https://buy.stripe.com/x')).toBeNull();
  });

  it('tells its own reference from an order id', () => {
    expect(isCheckoutRef('pck_0123456789abcdef0123456789abcdef')).toBe(true);
    expect(isCheckoutRef('ord_123')).toBe(false);
    expect(isCheckoutRef('guest-123')).toBe(false);
    expect(isCheckoutRef(null)).toBe(false);
    expect(isCheckoutRef(undefined)).toBe(false);
  });

  it('keeps only the buyer’s product’s words, unmarked, and drops every other product’s', () => {
    const page = [
      '<title>shared</title>',
      checkoutVariant('cohort-full', '<h1>Accelerator</h1>'),
      checkoutVariant('insiders-monthly', '<h1>Insiders</h1>\n<p>two lines</p>'),
      checkoutVariant('skill', '<h1>Skill</h1>'),
      '<form>shared</form>',
    ].join('\n');
    expect(pickCheckoutVariant(page, 'insiders-monthly')).toBe('<title>shared</title>\n\n<h1>Insiders</h1>\n<p>two lines</p>\n\n<form>shared</form>');
    expect(pickCheckoutVariant(page, 'skill')).not.toContain('Accelerator');
    expect(pickCheckoutVariant(page, 'skill')).not.toContain('<!--');
    // An unknown cart keeps none of them.
    expect(pickCheckoutVariant(page, 'nope')).toBe('<title>shared</title>\n\n\n\n<form>shared</form>');
  });

  it('says the form’s words without em dashes, and the skill note names the skill', () => {
    const words = [CHECKOUT_WORDS.submit, CHECKOUT_WORDS.note, ...Object.values(CHECKOUT_WORDS.errors)];
    for (const w of words) expect(w).not.toMatch(/[—–]/);
    expect(skillPickNote('Morning Brief')).toBe('On the next page, pick Morning Brief from the list.');
  });
});
