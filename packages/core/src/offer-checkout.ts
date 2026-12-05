// The AI Accelerator's pre-checkout page (D-288): one public page in front of each of the Accelerator's two
// Stripe Payment Links. It asks who is enrolling (name and email), an optional mobile number and the two
// optional SMS boxes every form that collects a number shows (`./sms-consent`), records the submission in
// `sms_form_consents`, and sends the buyer on to the Payment Link with `client_reference_id` (a `pck_` reference,
// so it can never be mistaken for an order id) and `prefilled_email`. Nothing on it is required to pay but a
// name and an email: no number, no box.
//
// Shared by the page (`apps/web/src/offer/render.ts`), the API (`apps/api/src/routes/offer-checkout.ts`) and the
// webhook (`apps/api/src/billing/webhook.ts`), so the path, the carts, the field names and the words are said once.

import { SMS_FIELD } from './sms-consent';
import type { CartId } from './offer';

/** The page's address, on www (and learn, like every public page). */
export const CHECKOUT_PATH = '/offer/checkout';

/** Where its form posts: under `/api/`, where the rate limit applies (D-137), as the waitlist's form does. */
export const CHECKOUT_POST_PATH = '/api/offer/checkout';

/** The carts it sells: the AI Accelerator's two. Every other cart keeps its own Payment Link. */
export const CHECKOUT_CARTS = ['cohort-full', 'cohort-two-pay'] as const satisfies readonly CartId[];
export type CheckoutCart = (typeof CHECKOUT_CARTS)[number];

export const isCheckoutCart = (id: string): id is CheckoutCart => (CHECKOUT_CARTS as readonly string[]).includes(id);

/** Where a buy button for `cart` goes: this page, which then sends the buyer to that cart's Payment Link. */
export const checkoutHref = (cart: CheckoutCart): string => `${CHECKOUT_PATH}?cart=${cart}`;

/**
 * The prefix of every reference this page hands Stripe as `client_reference_id`. Order ids start `ord`, so the
 * webhook's order lookup by `client_reference_id` never finds one of these; it links the order to the page's
 * row (`sms_form_consents.checkout_ref`) instead.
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

/** Each cart as the page names it, under the plan's name. */
export const CHECKOUT_OPTIONS: Readonly<Record<CheckoutCart, string>> = {
  'cohort-full': 'Paid in Full',
  'cohort-two-pay': 'Two Payments',
};

/** The page's words. Labels are Title Case; sentences are sentence case. */
export const CHECKOUT_WORDS = {
  title: 'Before You Pay | Amplified Impact',
  description: 'Your details for the Amplified AI Accelerator, then Stripe’s secure checkout.',
  heading: 'Before You Pay',
  lede: 'Tell us who is enrolling. You pay on the next page, through Stripe.',
  name: 'Full Name',
  email: 'Email',
  phone: SMS_FIELD.label,
  submit: 'Continue to Payment',
  note: 'Texts are optional. You can continue to payment without a mobile number or either box.',
  errors: {
    name: 'Enter your full name.',
    email: 'Enter a valid email address.',
  },
} as const;

/** The `%%token%%`s the API fills on each request (`fillTokens` in apps/api/src/routes/offer.ts). */
export const CHECKOUT_TOKENS = {
  cart: '%%checkout-cart%%',
  option: '%%checkout-option%%',
  name: '%%checkout-name%%',
  email: '%%checkout-email%%',
  phone: '%%checkout-phone%%',
  error: '%%checkout-error%%',
} as const;
