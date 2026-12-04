// D-279: the automatic-renewal terms in the post-purchase email (California's automatic renewal law, and its kind).
//
// The one email this app sends a new buyer is "Set your Amplified Impact password" (`set-password`, from
// `provisionOrder`). For a paid checkout it now names the cart (`renewal`), and the email adds, after its own two
// lines: what renews, how often and at what price (or "the price from your checkout" where the app holds no price
// constant), a minimum term where the plan has one, and how to cancel. A comp seat (nothing charged) and a set-password
// email for any other reason name no cart and read exactly as before.
//
// The words follow the Subscription Agreement's Sections 3 to 5 (`apps/web/src/legal/agreement.ts`, not edited here),
// and the prices are `@ai/core`'s constants, so the email and the pages state the same numbers.

import { AGENT_INSIDERS_MONTHLY_PRICE, INSIDERS_MONTHLY_PRICE } from '@ai/core/plan-prices';
import { CART_IDS, SUPPORT_EMAIL } from '@ai/core/offer';
import type { CartId } from '@ai/core/offer';

/** The agreement every order records, on the public site. */
export const AGREEMENT_URL = 'https://www.amplifiedimpact.io/agreement';

const MINIMUM = `This plan has a minimum term of three monthly payments, counted from your first paid charge. To cancel before your third payment, email ${SUPPORT_EMAIL}. Cancelling early does not end the payments due for the minimum term.`;

/** What renews, per cart. Every cart this app sells renews in some way. */
const TERMS: Readonly<Record<CartId, { renews: string; minimum: boolean }>> = {
  'cohort-full': {
    renews: `Automatic renewal: when your AI Accelerator’s 90 included days end, you continue as an Amplified Insiders for Team Leaders member at ${INSIDERS_MONTHLY_PRICE}, charged to the card you used each month until you cancel.`,
    minimum: false,
  },
  'cohort-two-pay': {
    renews: `Your second payment is charged one month after the first, and then the payments stop. Automatic renewal: when your AI Accelerator’s 90 included days end, you continue as an Amplified Insiders for Team Leaders member at ${INSIDERS_MONTHLY_PRICE}, charged to the card you used each month until you cancel.`,
    minimum: false,
  },
  'insiders-year': {
    renews: `Automatic renewal: when your year ends, you continue on the monthly membership at ${INSIDERS_MONTHLY_PRICE}, charged to the card you used each month until you cancel.`,
    minimum: false,
  },
  'insiders-monthly': {
    renews: `Automatic renewal: Amplified Insiders for Team Leaders is ${INSIDERS_MONTHLY_PRICE}, charged to the card you used each month until you cancel.`,
    minimum: true,
  },
  'insiders-agent-monthly': {
    renews: `Automatic renewal: Amplified Insiders for Agents is ${AGENT_INSIDERS_MONTHLY_PRICE}, charged to the card you used each month until you cancel.`,
    minimum: true,
  },
  'agents-upto15': {
    renews: 'Automatic renewal: after the months you paid for at checkout, the Amplified Team Plan’s monthly price from your checkout is charged to the card you used each month until you cancel.',
    minimum: true,
  },
  'agents-16to40': {
    renews: 'Automatic renewal: after the months you paid for at checkout, the Amplified Team Plan’s monthly price from your checkout is charged to the card you used each month until you cancel.',
    minimum: true,
  },
  'agent-monthly': {
    renews: 'Automatic renewal: the Amplified Agent Plan’s monthly price from your checkout is charged to the card you used each month, from your first paid charge, until you cancel.',
    minimum: true,
  },
  'agent-yearly': {
    renews: 'Automatic renewal: the Amplified Agent Plan’s yearly price from your checkout is charged to the card you used each year, from your first paid charge, until you cancel.',
    minimum: false,
  },
};

const CANCEL = `To cancel, use Manage Billing on your Skill Library page, or email ${SUPPORT_EMAIL}. Cancelling stops the next charge, and your plan stays open to the end of the period you paid for. Stripe emails a receipt for each charge.`;

export const isCartId = (v: unknown): v is CartId => typeof v === 'string' && (CART_IDS as readonly string[]).includes(v);

/** The renewal paragraphs for a cart, in order, then the line that points at the full terms. */
export function renewalParagraphs(cart: CartId): { paragraphs: string[]; termsLead: string; termsLink: string } {
  const t = TERMS[cart];
  return {
    paragraphs: [t.renews, ...(t.minimum ? [MINIMUM] : []), CANCEL],
    termsLead: 'Full terms: ',
    termsLink: AGREEMENT_URL,
  };
}
