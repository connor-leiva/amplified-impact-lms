// The AI Accelerator's pre-checkout page (D-288): `/offer/checkout?cart=cohort-full|cohort-two-pay`, the one
// public page in front of each of the Accelerator's two Stripe Payment Links. Every buy button for those two
// carts (the `%%link:cohort-*%%` tokens on /offer and the sales pages, and `/api/offer`'s `paymentLink` the
// homepage reads) points here; the Payment Links and their prices are unchanged.
//
//   GET  /offer/checkout?cart=…  → the page, filled per request; a cart that does not sell today (closed, sold
//                                  out, unset, the offer off) or is not one of the two goes to /pricing instead
//   POST /api/offer/checkout     → the page's plain form post (under `/api/`, where the rate limit applies, D-137):
//                                  one `sms_form_consents` row (name, email, the number as
//                                  typed, each box, the proof, the cart and a `pck_` reference), then 303 to the
//                                  cart's Payment Link with `client_reference_id=<pck_…>&prefilled_email=<email>`
//
// PAYING NEVER WAITS ON TEXTS. Only a name and a valid email are required. No number and no box is needed to go
// on to Stripe; a box ticked with no number, or with a number that is not one, is refused against the field, the
// way every form with the boxes refuses it, and the page comes back (from the post's address) with what was typed. With no database, or an
// insert that fails, nothing is recorded and the buyer still goes on to Stripe (without a reference): a lost row
// costs a text, never a sale.
//
// FORM-ACTION. helmet's CSP keeps `form-action 'self'`, which Chromium applies to every redirect a form post
// follows, so the 303 to Stripe would be blocked. The page alone (its GET, and the page again after a refusal)
// widens it to the cart's Payment Link origin and Stripe's checkout origin; every other response keeps the
// policy as it is.
//
// The webhook links the order to this row by `client_reference_id` (billing/webhook.ts); a `pck_` reference
// never matches an order id, so the order lookup it already does by that field is unchanged.

import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  CHECKOUT_FIELDS as F,
  CHECKOUT_IDS,
  CHECKOUT_OPTIONS,
  CHECKOUT_PATH,
  CHECKOUT_POST_PATH,
  CHECKOUT_REF_PREFIX,
  CHECKOUT_WORDS,
  EMAIL_MAX,
  NAME_MAX,
  isCheckoutCart,
} from '@ai/core/offer-checkout';
import type { CheckoutCart } from '@ai/core/offer-checkout';
import { SMS_FORMS, smsBoxesVerdict, smsFormRecord } from '@ai/core/sms-consent';
import { requireSameOrigin } from '../auth';
import { getDb } from '../db/client';
import { smsFormConsents } from '../db/schema';
import { FORM_CONTENT_TYPE, TERMS_VERSION, WAITLIST_BODY_LIMIT, WAITLIST_RATE_MAX, WAITLIST_RATE_WINDOW, signUpPage } from './ai101';

/** Where a cart that does not sell today, or no cart, goes: Programs and Pricing, which says why. */
export const CHECKOUT_FALLBACK = '/pricing';

/** Stripe's hosted checkout, where a Payment Link may hand the buyer on. */
export const STRIPE_CHECKOUT_ORIGIN = 'https://checkout.stripe.com';

export interface CheckoutRouteOptions {
  /** `apps/web/dist/offer-checkout.html`; null answers 404 (the build did not run). */
  page: string | null;
  /** Whether a database is configured: without one nothing is recorded, and the buyer still goes on to Stripe. */
  database: boolean;
  /** The cart's Payment Link while it sells (the cohort on sale's), else null. */
  linkFor: (cart: CheckoutCart) => Promise<string | null>;
  now: () => number;
  /** Fills `%%token%%`s, escaped (`fillTokens` in routes/offer.ts). */
  fill: (template: string, values: Readonly<Record<string, string>>) => string;
}

// --- the rules -----------------------------------------------------------------------------------

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** A checkbox: `on` from a plain form post, absent when unticked. Consent is never inferred from anything else. */
const ticked = (v: string | undefined): boolean => v === 'on' || v === 'true';

export type CheckoutField = 'name' | 'email' | 'phone' | 'consent';

export type CheckoutVerdict =
  | { kind: 'spam' }
  | { kind: 'invalid'; field: CheckoutField; error: string }
  | { kind: 'valid'; name: string; email: string; phone: string | null; program: boolean; marketing: boolean };

/**
 * A submission, checked. Pure. The honeypot first (a bot is sent on as if it passed, and nothing is stored), then
 * the fields in the page's order: the name, the email, and the number and boxes by the rule every form with the
 * boxes uses (`smsBoxesVerdict`): a number is optional, a box needs one, and a ticked box needs today's words.
 */
export function checkoutVerdict(body: Readonly<Record<string, string | undefined>>): CheckoutVerdict {
  if ((body[F.honeypot] ?? '').trim() !== '') return { kind: 'spam' };
  const name = (body[F.name] ?? '').trim();
  if (name === '' || name.length > NAME_MAX) return { kind: 'invalid', field: 'name', error: CHECKOUT_WORDS.errors.name };
  const email = (body[F.email] ?? '').trim().toLowerCase();
  if (email.length > EMAIL_MAX || !EMAIL.test(email)) return { kind: 'invalid', field: 'email', error: CHECKOUT_WORDS.errors.email };
  const phone = body[F.phone] ?? '';
  const boxes = smsBoxesVerdict({
    phone,
    program: ticked(body[F.program]),
    marketing: ticked(body[F.marketing]),
    version: (body[F.version] ?? '').trim(),
  });
  if (boxes.kind === 'invalid') return { kind: 'invalid', field: boxes.field, error: boxes.error };
  return { kind: 'valid', name, email, phone: boxes.phone, program: boxes.program, marketing: boxes.marketing };
}

/** A fresh reference for Stripe's `client_reference_id`: `pck_` and 32 hex digits (Stripe allows letters, digits, `-` and `_`). */
export const newCheckoutRef = (): string => `${CHECKOUT_REF_PREFIX}${randomUUID().replace(/-/g, '')}`;

/** The Payment Link with the reference (when one was recorded) and the email Stripe pre-fills. The link is otherwise as set. */
export function paymentLinkUrl(link: string, ref: string | null, email: string): string {
  const url = new URL(link);
  if (ref) url.searchParams.set('client_reference_id', ref);
  url.searchParams.set('prefilled_email', email);
  return url.href;
}

/** `form-action` widened to `origins` (each once), or the policy unchanged when it has no such directive. */
export function withFormAction(csp: string, origins: readonly string[]): string {
  const parts = csp.split(';');
  const at = parts.findIndex((p) => p.trim().split(/\s+/)[0] === 'form-action');
  if (at < 0) return csp;
  const have = parts[at]!.trim().split(/\s+/);
  const add = [...new Set(origins)].filter((o) => !have.includes(o));
  if (!add.length) return csp;
  parts[at] = `${parts[at]!.match(/^\s*/)?.[0] ?? ''}${[...have, ...add].join(' ')}`;
  return parts.join(';');
}

/** Where the page's form may lead: the Payment Link's own origin and Stripe's checkout. */
export function formTargets(link: string): string[] {
  try {
    const url = new URL(link);
    return url.protocol === 'https:' ? [url.origin, STRIPE_CHECKOUT_ORIGIN] : [];
  } catch {
    return [];
  }
}

// --- the page ------------------------------------------------------------------------------------

export interface CheckoutPageFill {
  cart: CheckoutCart;
  name?: string;
  email?: string;
  phone?: string;
  program?: boolean;
  marketing?: boolean;
  error?: { field: CheckoutField; text: string } | null;
}

const FIELD_ID: Readonly<Record<Exclude<CheckoutField, 'consent'>, string>> = {
  name: CHECKOUT_IDS.name,
  email: CHECKOUT_IDS.email,
  phone: CHECKOUT_IDS.phone,
};

/** Adds `attrs` to the element with this id, once. The ids are the page's own (`CHECKOUT_IDS`), so the match is exact. */
const mark = (html: string, id: string, attrs: string): string => html.replace(`id="${id}"`, `id="${id}" ${attrs}`);

/** The page for a cart: blank on a first visit; after a refusal, what was typed, the boxes as they were, and why. */
export function checkoutPage(template: string, fill: CheckoutPageFill, fillTokens: CheckoutRouteOptions['fill']): string {
  let html = fillTokens(template, {
    'checkout-cart': fill.cart,
    'checkout-option': CHECKOUT_OPTIONS[fill.cart],
    'checkout-name': fill.name ?? '',
    'checkout-email': fill.email ?? '',
    'checkout-phone': fill.phone ?? '',
    'checkout-error': fill.error?.text ?? '',
  });
  if (fill.program) html = mark(html, CHECKOUT_IDS.program, 'checked');
  if (fill.marketing) html = mark(html, CHECKOUT_IDS.marketing, 'checked');
  const field = fill.error?.field;
  if (field && field !== 'consent') html = mark(html, FIELD_ID[field], `aria-invalid="true" aria-describedby="${CHECKOUT_IDS.error}"`);
  return html;
}

function sendCheckout(reply: FastifyReply, code: number, html: string, link: string): FastifyReply {
  const csp = reply.getHeader('content-security-policy');
  if (typeof csp === 'string' && csp !== '') reply.header('content-security-policy', withFormAction(csp, formTargets(link)));
  return reply
    .code(code)
    .type('text/html; charset=utf-8')
    .header('cache-control', 'no-store')
    // So the plain form post carries a real Origin, which `requireSameOrigin` checks.
    .header('referrer-policy', 'same-origin')
    .send(html);
}

// --- registration --------------------------------------------------------------------------------

const queryOf = (req: FastifyRequest): Record<string, string | undefined> => (req.query ?? {}) as Record<string, string | undefined>;

/** A form field as a string: the body parser keeps strings only, so anything else reads as absent. */
const fieldsOf = (body: unknown): Record<string, string | undefined> => {
  const out: Record<string, string | undefined> = {};
  if (typeof body !== 'object' || body === null) return out;
  for (const [k, v] of Object.entries(body as Record<string, unknown>)) if (typeof v === 'string') out[k] = v;
  return out;
};

export async function registerOfferCheckout(app: FastifyInstance, options: CheckoutRouteOptions): Promise<void> {
  const { page } = options;

  app.get(CHECKOUT_PATH, { config: { rateLimit: false } }, async (req, reply): Promise<FastifyReply> => {
    if (page === null) return reply.code(404).send({ error: 'Not found' });
    const cart = queryOf(req).cart ?? '';
    if (!isCheckoutCart(cart)) return reply.redirect(CHECKOUT_FALLBACK, 302);
    const link = await options.linkFor(cart);
    if (!link) return reply.redirect(CHECKOUT_FALLBACK, 302);
    return sendCheckout(reply, 200, checkoutPage(page, { cart }, options.fill), link);
  });

  await app.register(async (scope) => {
    // Scoped to this plugin, as the waitlist's is: no other route in the API takes a form body.
    scope.addContentTypeParser(
      FORM_CONTENT_TYPE,
      { parseAs: 'string', bodyLimit: WAITLIST_BODY_LIMIT },
      (_req: FastifyRequest, body: string | Buffer, done: (err: Error | null, body?: unknown) => void) => {
        done(null, Object.fromEntries(new URLSearchParams(String(body))));
      },
    );

    scope.post(
      CHECKOUT_POST_PATH,
      {
        bodyLimit: WAITLIST_BODY_LIMIT,
        // Origin only: a plain form post on purpose. An absent Origin passes (curl, `app.inject`); a foreign one is 403.
        preHandler: requireSameOrigin,
        config: { rateLimit: { max: WAITLIST_RATE_MAX, timeWindow: WAITLIST_RATE_WINDOW } },
      },
      async (req, reply): Promise<FastifyReply> => {
        if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith(FORM_CONTENT_TYPE)) {
          return reply.code(415).send({ error: `The pre-checkout page takes ${FORM_CONTENT_TYPE}.` });
        }
        const body = fieldsOf(req.body);
        const cart = body[F.cart] ?? '';
        if (!isCheckoutCart(cart)) return reply.redirect(CHECKOUT_FALLBACK, 303);
        const link = await options.linkFor(cart);
        if (!link) return reply.redirect(CHECKOUT_FALLBACK, 303);

        const verdict = checkoutVerdict(body);
        if (verdict.kind === 'spam') {
          req.log.info({ cart }, 'offer checkout: honeypot filled; sent on to Stripe and stored nothing');
          return reply.redirect(link, 303);
        }
        if (verdict.kind === 'invalid') {
          if (page === null) return reply.code(400).send({ error: verdict.error, field: verdict.field });
          const again = checkoutPage(
            page,
            {
              cart,
              name: body[F.name] ?? '',
              email: body[F.email] ?? '',
              phone: body[F.phone] ?? '',
              program: ticked(body[F.program]),
              marketing: ticked(body[F.marketing]),
              error: { field: verdict.field, text: verdict.error },
            },
            options.fill,
          );
          return sendCheckout(reply, 422, again, link);
        }

        let ref: string | null = null;
        if (options.database) {
          const candidate = newCheckoutRef();
          try {
            const now = options.now();
            await getDb()
              .insert(smsFormConsents)
              .values({
                ...smsFormRecord(
                  { phone: verdict.phone, program: verdict.program, marketing: verdict.marketing },
                  { now, sourceUrl: signUpPage(req, CHECKOUT_PATH), termsVersion: TERMS_VERSION },
                  SMS_FORMS.acceleratorCheckout,
                ),
                email: verdict.email,
                name: verdict.name,
                checkoutRef: candidate,
                cart,
              });
            ref = candidate;
          } catch (err: unknown) {
            // Not rethrown: drizzle's message carries every bound value, this buyer's email and number among them.
            // The buyer still pays; only the row (and so any text) is lost.
            const cause = (err as { cause?: { code?: unknown } }).cause;
            const code = (err as { code?: unknown }).code ?? cause?.code;
            req.log.error({ code: typeof code === 'string' ? code : undefined, cart }, 'offer checkout: insert failed; sent on to Stripe unrecorded');
          }
        }
        // Whether each box was ticked, never the number or the address.
        req.log.info({ cart, recorded: ref !== null, program: verdict.program, marketing: verdict.marketing }, 'offer checkout: sent on to Stripe');
        return reply.redirect(paymentLinkUrl(link, ref, verdict.email), 303);
      },
    );
  });
}
