// The pre-checkout page (D-288, D-289): `/offer/checkout?cart=<cart>`, the one public page in front of every Stripe
// Payment Link the site sells through, and `/offer/checkout?cart=skill&skill=<page>` in front of a signed-out
// visitor's $37 skill. Every public buy button points here: the `%%link:<cart>%%` tokens on /offer, /forum, the
// sales pages and the guides, the homepage's cards (from `/api/offer`), the Skill Library's and the learner Home's
// upgrade buttons, and each skill page's "Get This Skill, $37". The Payment Links and their prices are unchanged.
//
//   GET  /offer/checkout?cart=…  → the page, filled per request with that product's words; a cart that does not sell
//                                  today (closed, sold out, unset, the offer off), a skill that is not for sale, or
//                                  anything else goes to /pricing instead
//   POST /api/offer/checkout     → the page's plain form post (under `/api/`, where the rate limit applies, D-137):
//                                  one `sms_form_consents` row (name, email, the number as typed, each box, the
//                                  proof, the cart and a `pck_` reference), then 303 to the product's checkout with
//                                  `client_reference_id=<pck_…>&prefilled_email=<email>`
//
// THE $37 SKILL (D-289). Signed out, it sells through its stopgap Payment Link (`SKILL_STOPGAP_LINK`, whose skill
// dropdown no link can fill, so the page says which to pick) or, with `SKILL_GUEST_CHECKOUT` on, a guest Checkout
// Session made here after the post, with the reference and the email. The signed-in in-app purchase
// (`POST /api/skills/:id/checkout`) is a Checkout Session for a known learner and does not come here.
//
// PAYING NEVER WAITS ON TEXTS. Only a name and a valid email are required. No number and no box is needed to go
// on to Stripe; a box ticked with no number, or with a number that is not one, is refused against the field, the
// way every form with the boxes refuses it, and the page comes back (from the post's address) with what was typed.
// With no database, or an insert that fails, nothing is recorded and the buyer still goes on to Stripe (without a
// reference): a lost row costs a text, never a sale.
//
// FORM-ACTION. helmet's CSP keeps `form-action 'self'`, which Chromium applies to every redirect a form post
// follows, so the 303 to Stripe would be blocked. The page alone (its GET, and the page again after a refusal)
// widens it to the product's Payment Link origin and Stripe's checkout origin; every other response keeps the
// policy as it is.
//
// The webhook links the row to the checkout by `client_reference_id` (billing/webhook.ts): the session for every
// product, and the order for a plan. A `pck_` reference never matches an order id, so the order lookup it already
// does by that field is unchanged.

import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import {
  CHECKOUT_FIELDS as F,
  CHECKOUT_IDS,
  CHECKOUT_PATH,
  CHECKOUT_POST_PATH,
  CHECKOUT_REF_PREFIX,
  CHECKOUT_WORDS,
  EMAIL_MAX,
  NAME_MAX,
  SKILL_CHECKOUT_CART,
  isCheckoutCart,
  isPlanCart,
  pickCheckoutVariant,
  skillPickNote,
} from '@ai/core/offer-checkout';
import type { CheckoutCart } from '@ai/core/offer-checkout';
import type { CartId } from '@ai/core/offer';
import { SKILL_STOPGAP_LINK } from '@ai/core/offer';
import { skillIdOfPage } from '@ai/core/skill-guides';
import { SMS_FORMS, smsBoxesVerdict, smsFormRecord } from '@ai/core/sms-consent';
import { requireSameOrigin } from '../auth';
import { getDb } from '../db/client';
import { skills, smsFormConsents } from '../db/schema';
import { formConfirmation, requestConfirmation } from '../sms/messages';
import { FORM_CONTENT_TYPE, TERMS_VERSION, WAITLIST_BODY_LIMIT, WAITLIST_RATE_MAX, WAITLIST_RATE_WINDOW, signUpPage } from './ai101';

/** Where a cart that does not sell today, a skill not for sale, or no cart, goes: Programs and Pricing, which says why. */
export const CHECKOUT_FALLBACK = '/pricing';

/** A skill a signed-out visitor may buy today: published, paid, released. */
export interface CheckoutSkill {
  id: string;
  /** Its www page's name, as `?skill=` says it. */
  page: string;
  title: string;
}

/** What the page sells a buyer: a cart's Payment Link, or the $37 skill. */
export type CheckoutTarget =
  | { kind: 'cart'; cart: CartId; link: string }
  | { kind: 'skill'; skill: CheckoutSkill; link: string; stopgap: boolean };

/** Stripe's hosted checkout, where a Payment Link may hand the buyer on. */
export const STRIPE_CHECKOUT_ORIGIN = 'https://checkout.stripe.com';

export interface CheckoutRouteOptions {
  /** `apps/web/dist/offer-checkout.html`; null answers 404 (the build did not run). */
  page: string | null;
  /** Whether a database is configured: without one nothing is recorded, and the buyer still goes on to Stripe. */
  database: boolean;
  /** The cart's Payment Link while it sells (the AI Accelerator's: the cohort on sale's), else null. */
  linkFor: (cart: CartId) => Promise<string | null>;
  /** The skill a `?skill=` names, while a signed-out visitor may buy it, else null. */
  skillFor: (page: string) => Promise<CheckoutSkill | null>;
  /** Whether the $37 skill sells through a guest Checkout Session (`SKILL_GUEST_CHECKOUT`) rather than its stopgap link. */
  skillSession: boolean;
  /** A guest Checkout Session for the skill, after the post: its address, or null (the buyer gets the stopgap link). */
  createSkillSession: (skill: CheckoutSkill, buyer: { ref: string | null; email: string }) => Promise<string | null>;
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
  /** The skill, for the skill's page. */
  skill?: CheckoutSkill | null;
  /** The skill sells through its stopgap Payment Link, whose dropdown the buyer fills: the page says which to pick. */
  stopgap?: boolean;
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

/**
 * The page for a product: only its own words (`pickCheckoutVariant`), blank on a first visit; after a refusal, what
 * was typed, the boxes as they were, and why.
 */
export function checkoutPage(template: string, fill: CheckoutPageFill, fillTokens: CheckoutRouteOptions['fill']): string {
  const skill = fill.skill ?? null;
  let html = fillTokens(pickCheckoutVariant(template, fill.cart), {
    'checkout-cart': fill.cart,
    'checkout-skill': skill?.page ?? '',
    'checkout-item': skill?.title ?? '',
    // After the intro's last sentence, so it starts with its space.
    'checkout-skill-note': skill && fill.stopgap ? ` ${skillPickNote(skill.title)}` : '',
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

/**
 * The skill a `?skill=` names, while a signed-out visitor may buy it: a guided page's skill that is published, paid
 * and released (the rules the guest checkout always had). Null for anything else, and with no database.
 */
export async function skillForSale(page: string, now: number): Promise<CheckoutSkill | null> {
  const id = skillIdOfPage(page);
  if (!id) return null;
  const [row] = await getDb()
    .select({ id: skills.id, title: skills.title, status: skills.status, free: skills.free, releasedAt: skills.releasedAt })
    .from(skills)
    .where(eq(skills.id, id))
    .limit(1);
  if (!row || row.status !== 'published' || row.free || row.releasedAt > now) return null;
  return { id: row.id, page, title: row.title };
}

export async function registerOfferCheckout(app: FastifyInstance, options: CheckoutRouteOptions): Promise<void> {
  const { page } = options;

  /** What `cart` (and, for the skill, `skill`) sells today, or null: the page then sends the visitor to /pricing. */
  const targetOf = async (cart: CheckoutCart, skillPage: string, log: FastifyRequest['log']): Promise<CheckoutTarget | null> => {
    if (isPlanCart(cart)) {
      const link = await options.linkFor(cart);
      return link ? { kind: 'cart', cart, link } : null;
    }
    if (skillPage === '') return null;
    let skill: CheckoutSkill | null = null;
    try {
      skill = await options.skillFor(skillPage);
    } catch (err: unknown) {
      log.error({ reason: err instanceof Error ? err.name : 'error' }, 'offer checkout: the skill could not be read; sent to /pricing');
    }
    return skill ? { kind: 'skill', skill, link: SKILL_STOPGAP_LINK, stopgap: !options.skillSession } : null;
  };

  /** The page's fill for a target: the cart, and the skill's name and note on the skill's page. */
  const productFill = (target: CheckoutTarget): Pick<CheckoutPageFill, 'cart' | 'skill' | 'stopgap'> =>
    target.kind === 'cart'
      ? { cart: target.cart }
      : { cart: SKILL_CHECKOUT_CART, skill: target.skill, stopgap: target.stopgap };

  app.get(CHECKOUT_PATH, { config: { rateLimit: false } }, async (req, reply): Promise<FastifyReply> => {
    if (page === null) return reply.code(404).send({ error: 'Not found' });
    const q = queryOf(req);
    const cart = q.cart ?? '';
    if (!isCheckoutCart(cart)) return reply.redirect(CHECKOUT_FALLBACK, 302);
    const target = await targetOf(cart, q.skill ?? '', req.log);
    if (!target) return reply.redirect(CHECKOUT_FALLBACK, 302);
    return sendCheckout(reply, 200, checkoutPage(page, productFill(target), options.fill), target.link);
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
        const target = await targetOf(cart, body[F.skill] ?? '', req.log);
        if (!target) return reply.redirect(CHECKOUT_FALLBACK, 303);
        const skill = target.kind === 'skill' ? target.skill.id : undefined;

        const verdict = checkoutVerdict(body);
        if (verdict.kind === 'spam') {
          // On to the plain link, never a Checkout Session made for a bot.
          req.log.info({ cart, skill }, 'offer checkout: honeypot filled; sent on to Stripe and stored nothing');
          return reply.redirect(target.link, 303);
        }
        if (verdict.kind === 'invalid') {
          if (page === null) return reply.code(400).send({ error: verdict.error, field: verdict.field });
          const again = checkoutPage(
            page,
            {
              ...productFill(target),
              name: body[F.name] ?? '',
              email: body[F.email] ?? '',
              phone: body[F.phone] ?? '',
              program: ticked(body[F.program]),
              marketing: ticked(body[F.marketing]),
              error: { field: verdict.field, text: verdict.error },
            },
            options.fill,
          );
          return sendCheckout(reply, 422, again, target.link);
        }

        let ref: string | null = null;
        if (options.database) {
          const candidate = newCheckoutRef();
          try {
            const now = options.now();
            const record = smsFormRecord(
              { phone: verdict.phone, program: verdict.program, marketing: verdict.marketing },
              { now, sourceUrl: signUpPage(req, CHECKOUT_PATH), termsVersion: TERMS_VERSION },
              SMS_FORMS.checkout,
            );
            const [row] = await getDb()
              .insert(smsFormConsents)
              .values({ ...record, email: verdict.email, name: verdict.name, checkoutRef: candidate, cart })
              .returning({ id: smsFormConsents.id });
            ref = candidate;
            // D-290: the opt-in confirmation for each box newly ticked, in the background; the buyer never waits on it.
            requestConfirmation(formConfirmation(row!.id, record), req.log);
          } catch (err: unknown) {
            // Not rethrown: drizzle's message carries every bound value, this buyer's email and number among them.
            // The buyer still pays; only the row (and so any text) is lost.
            const cause = (err as { cause?: { code?: unknown } }).cause;
            const code = (err as { code?: unknown }).code ?? cause?.code;
            req.log.error({ code: typeof code === 'string' ? code : undefined, cart }, 'offer checkout: insert failed; sent on to Stripe unrecorded');
          }
        }

        let to = paymentLinkUrl(target.link, ref, verdict.email);
        if (target.kind === 'skill' && !target.stopgap) {
          try {
            const url = await options.createSkillSession(target.skill, { ref, email: verdict.email });
            if (url) to = url;
            else req.log.error({ skill }, 'offer checkout: no guest skill checkout; sent to the stopgap link');
          } catch (err: unknown) {
            req.log.error({ skill, reason: err instanceof Error ? err.name : 'error' }, 'offer checkout: the guest skill checkout failed; sent to the stopgap link');
          }
        }
        // Whether each box was ticked, never the number or the address.
        req.log.info({ cart, skill, recorded: ref !== null, program: verdict.program, marketing: verdict.marketing }, 'offer checkout: sent on to Stripe');
        return reply.redirect(to, 303);
      },
    );
  });
}
