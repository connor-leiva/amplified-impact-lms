// The pre-checkout page (D-288, D-289): one public page in front of every Stripe Payment Link the site sells
// through, the AI Accelerator's two since D-288 and, since D-289, every cart (Amplified Insiders, Insiders for
// Agents, the Team Plan and the Agent Plan) and the $37 skill a signed-out visitor buys. It asks who is buying
// (name and email), an optional mobile number and the two optional SMS boxes every form that collects a number
// shows (`./sms-consent`), records the submission in `sms_form_consents`, and sends the buyer on to the product's
// own Payment Link with `client_reference_id` (a `pck_` reference, so it can never be mistaken for an order id)
// and `prefilled_email`. Nothing on it is required to pay but a name and an email: no number, no box.
//
// Shared by the page (`apps/web/src/offer/render.ts`), the API (`apps/api/src/routes/offer-checkout.ts`), the
// webhook (`apps/api/src/billing/webhook.ts`) and every page that draws a buy button, so the path, the carts, the
// field names and the words are said once.

import { SMS_FIELD } from './sms-consent';
import { CART_IDS } from './offer';
import type { CartId } from './offer';

/** The page's address, on www (and learn, like every public page). */
export const CHECKOUT_PATH = '/offer/checkout';

/** Where its form posts: under `/api/`, where the rate limit applies (D-137), as the waitlist's form does. */
export const CHECKOUT_POST_PATH = '/api/offer/checkout';

/**
 * The $37 skill, bought signed out (D-289). Not a cart (`CART_IDS`): one product, its own stopgap Payment Link, or
 * the guest Checkout Session when `SKILL_GUEST_CHECKOUT` is on. The page names the skill (`?skill=<its page>`).
 */
export const SKILL_CHECKOUT_CART = 'skill' as const;

/** Everything the page sells: every cart, then the $37 skill. */
export const CHECKOUT_CARTS = [...CART_IDS, SKILL_CHECKOUT_CART] as const;
export type CheckoutCart = CartId | typeof SKILL_CHECKOUT_CART;

export const isCheckoutCart = (id: string): id is CheckoutCart => (CHECKOUT_CARTS as readonly string[]).includes(id);

/** A cart rather than the skill. */
export const isPlanCart = (id: CheckoutCart): id is CartId => id !== SKILL_CHECKOUT_CART;

/** Where a buy button for `cart` goes: this page, which then sends the buyer to that cart's Payment Link. */
export const checkoutHref = (cart: CartId): string => `${CHECKOUT_PATH}?cart=${cart}`;

/** Where a skill's $37 button goes: this page, for that skill (its www page's name, `guidePageOf`). */
export const skillCheckoutHref = (page: string): string => `${CHECKOUT_PATH}?cart=${SKILL_CHECKOUT_CART}&skill=${encodeURIComponent(page)}`;

/**
 * A buy button's href, from the cart's Payment Link as `GET /api/offer` reports it: this page while the cart has an
 * https link, and nothing (no button) when it has none or the cart is not one this page sells. Never the Payment
 * Link itself: since D-289 no buy button goes straight to Stripe.
 */
export function buyHref(cart: string, paymentLink: string | null | undefined): string | null {
  if (typeof paymentLink !== 'string' || !paymentLink.startsWith('https://')) return null;
  if (!isCheckoutCart(cart) || !isPlanCart(cart)) return null;
  return checkoutHref(cart);
}

/**
 * The prefix of every reference this page hands Stripe as `client_reference_id`. Order ids start `ord`, so the
 * webhook's order lookup by `client_reference_id` never finds one of these; it links the order (or the skill
 * purchase) to the page's row (`sms_form_consents.checkout_ref`) instead.
 */
export const CHECKOUT_REF_PREFIX = 'pck_';

export const isCheckoutRef = (ref: string | null | undefined): ref is string =>
  typeof ref === 'string' && ref.startsWith(CHECKOUT_REF_PREFIX);

/** The form's field names, as the page posts them and the API reads them. */
export const CHECKOUT_FIELDS = {
  name: 'name',
  email: 'email',
  phone: 'phone',
  program: 'smsConsent',
  marketing: 'smsMarketing',
  version: 'smsVersion',
  cart: 'cart',
  skill: 'skill',
  honeypot: 'website',
} as const;

/** The inputs' ids, which the API marks (`checked`, `aria-invalid`) when it draws the page again after a refusal. */
export const CHECKOUT_IDS = {
  form: 'checkout-form',
  name: 'co-name',
  email: 'co-email',
  phone: 'co-phone',
  program: 'co-sms',
  marketing: 'co-sms-marketing',
  error: 'co-error',
} as const;

export const NAME_MAX = 120;
export const EMAIL_MAX = 254;

/**
 * Each cart's option, as its plan sells it: "Amplified AI Accelerator, Paid in Full". The page prints it beside the
 * plan's name, and the analytics tag reports a cart under the same words (`cartItemName`).
 */
export const CART_OPTION_NAMES: Readonly<Record<CartId, string>> = {
  'cohort-full': 'Paid in Full',
  'cohort-two-pay': 'Two Payments',
  'insiders-year': 'One Year',
  'insiders-monthly': 'Monthly',
  'insiders-agent-monthly': 'Monthly',
  'agents-upto15': 'Up to 15 Agents',
  'agents-16to40': '16 to 40 Agents',
  'agent-monthly': 'Monthly',
  'agent-yearly': 'Yearly',
};

/** The skill's option line, beside its name. */
export const SKILL_OPTION_NAME = 'One Skill';

/**
 * The form's words, the same on every product's page (Connor's voice, D-289). Labels are Title Case; sentences are
 * sentence case; no em dashes. Each product's heading, intro and price line are drawn by
 * `apps/web/src/offer/checkout-content.ts`, from the words /offer and /pricing already print.
 */
export const CHECKOUT_WORDS = {
  name: 'Full Name',
  email: 'Email',
  phone: SMS_FIELD.label,
  submit: 'Take Me to Checkout',
  note: 'Texts are totally optional. Skip the number and both boxes, and you’ll still go straight to checkout.',
  errors: {
    name: 'Pop in your full name so we know who’s joining us.',
    email: 'That email doesn’t look quite right. Give it another look.',
  },
} as const;

/** The `%%token%%`s the API fills on each request (`fillTokens` in apps/api/src/routes/offer.ts). */
export const CHECKOUT_TOKENS = {
  cart: '%%checkout-cart%%',
  name: '%%checkout-name%%',
  email: '%%checkout-email%%',
  phone: '%%checkout-phone%%',
  error: '%%checkout-error%%',
  /** The skill's www page name (`?skill=`), posted back with the form. Empty for a cart. */
  skill: '%%checkout-skill%%',
  /** The skill's title, beside "One Skill". Empty for a cart. */
  item: '%%checkout-item%%',
  /** For a skill sold through the stopgap Payment Link: the line that says to pick it there. Else empty. */
  skillNote: '%%checkout-skill-note%%',
} as const;

/** The stopgap Payment Link asks which skill (a dropdown no link can preselect): the page says so under the intro. */
export const skillPickNote = (title: string): string => `On the next page, pick ${title} from the list.`;

// --- one page, one product's words -----------------------------------------------------------------
// The built page holds every product's heading, intro and price line, each between `<!--co:<cart>-->` and
// `<!--/co:<cart>-->`. The API keeps the buyer's cart's and drops the rest before it fills the tokens, so the page a
// buyer gets names one product, with no hidden copies of the others.

const VARIANT = /<!--co:([a-z0-9-]+)-->([\s\S]*?)<!--\/co:\1-->/g;

/** `html`, marked as `cart`'s own: kept for that cart's buyer, dropped for every other. */
export const checkoutVariant = (cart: CheckoutCart, html: string): string => `<!--co:${cart}-->${html}<!--/co:${cart}-->`;

/** The page with only `cart`'s marked parts kept, unmarked. An unknown cart keeps none. */
export function pickCheckoutVariant(html: string, cart: string): string {
  return html.replace(VARIANT, (_whole, id: string, body: string) => (id === cart ? body : ''));
}
