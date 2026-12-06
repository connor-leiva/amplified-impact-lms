// What the pre-checkout page (D-288, D-289) says about each product it sells: the tab's title, the description, the
// heading, the intro, and the line naming the product and the option chosen. The form's own words (labels, button,
// note, errors) are `CHECKOUT_WORDS` in @ai/core/offer-checkout, the same on every product's page.
//
// CONNOR'S VOICE (Connor, D-289): energetic, conversational, fun. Headings are Title Case; sentences are
// sentence case; no em dashes. No new numbers: every fact here is one the product's own card already states
// (`./content.ts` OFFERS, `../site/offers-content.ts`, `SKILL_PURCHASE` in @ai/core/offer), and no amount is quoted,
// since Stripe shows the exact total one click later and the AI Accelerator's and the Team Plan's depend on the cohort
// on sale and the founding window. The product's name is its plan's (`PLAN_NAMES`) and the option its cart's
// (`CART_OPTION_NAMES`), so this page and the analytics tag name a cart the same way.

import { CARTS, PLAN_NAMES } from '@ai/core/offer';
import type { CartId, PlanKind } from '@ai/core/offer';
import { CART_OPTION_NAMES, SKILL_CHECKOUT_CART, SKILL_OPTION_NAME } from '@ai/core/offer-checkout';
import type { CheckoutCart } from '@ai/core/offer-checkout';

export interface CheckoutCopy {
  title: string;
  description: string;
  heading: string;
  lede: string;
}

/** The plans this page sells, each one's words shared by its carts (the AI Accelerator's two, Insiders' two, ...). */
type SoldPlan = Exclude<PlanKind, 'library'>;

const SUFFIX = ' | Amplified Impact';

/** "A quick hello before you join Amplified Insiders. Then it’s Stripe’s secure checkout." */
const describe = (what: string): string => `A quick hello before you ${what}. Then it’s Stripe’s secure checkout.`;

export const CHECKOUT_COPY: Readonly<Record<SoldPlan | typeof SKILL_CHECKOUT_CART, CheckoutCopy>> = {
  cohort: {
    title: `Lock In Your Seat${SUFFIX}`,
    description: describe(`join the ${PLAN_NAMES.cohort}`),
    heading: 'Let’s Lock In Your Seat!',
    lede: 'We’re so pumped you’re in. Drop your name and email, hit the button, and you’ll finish up on Stripe’s secure checkout. Then the fun part starts: building your AI employees together.',
  },
  membership: {
    title: `Join ${PLAN_NAMES.membership}${SUFFIX}`,
    description: describe(`join ${PLAN_NAMES.membership}`),
    heading: 'Welcome to the Inside!',
    lede: 'Every skill, fresh ones every month, and a seat at weekly office hours. Love it. Drop your name and email, and Stripe’s secure checkout is one click away.',
  },
  insiders_agent: {
    title: `Join ${PLAN_NAMES.insiders_agent}${SUFFIX}`,
    description: describe(`join ${PLAN_NAMES.insiders_agent}`),
    heading: 'Every Agent Skill, Coming Right Up!',
    lede: 'Every agent skill plus weekly office hours, all yours. This is where AI starts doing real work for you. Drop your name and email, and Stripe’s secure checkout is one click away.',
  },
  agents: {
    title: `Get the ${PLAN_NAMES.agents}${SUFFIX}`,
    description: describe(`get the ${PLAN_NAMES.agents}`),
    heading: 'Let’s Get Your Whole Team on AI!',
    lede: 'Your agents are going to love this. Drop your name and email, and you’ll wrap it up on Stripe’s secure checkout. Then we get every agent using AI.',
  },
  agent_plan: {
    title: `Get the ${PLAN_NAMES.agent_plan}${SUFFIX}`,
    description: describe(`get the ${PLAN_NAMES.agent_plan}`),
    heading: 'Let’s Get You Rolling!',
    lede: 'Every agent skill, a live training every week, and weekly office hours. So good. Drop your name and email, and you’ll wrap it up on Stripe’s secure checkout.',
  },
  skill: {
    title: `Get Your Skill${SUFFIX}`,
    description: describe('grab your skill'),
    heading: 'Great Pick!',
    lede: 'This one’s yours to keep, updates included. Drop your name and email, and you’ll grab it on Stripe’s secure checkout.',
  },
};

/** The plan a cart sells. */
const planOf = (cart: CartId): SoldPlan => CARTS[cart].plan as SoldPlan;

/** A product's words: its plan's, or the skill's. */
export const checkoutCopy = (cart: CheckoutCart): CheckoutCopy =>
  CHECKOUT_COPY[cart === SKILL_CHECKOUT_CART ? SKILL_CHECKOUT_CART : planOf(cart)];

/**
 * The product line under the intro: the plan's name and the cart's option ("Amplified Insiders", "One Year"). The
 * skill's name is the API's to fill (`CHECKOUT_TOKENS.item`), so for the skill this gives null and the option.
 */
export const checkoutProduct = (cart: CheckoutCart): { name: string | null; option: string } =>
  cart === SKILL_CHECKOUT_CART
    ? { name: null, option: SKILL_OPTION_NAME }
    : { name: PLAN_NAMES[CARTS[cart].plan as PlanKind], option: CART_OPTION_NAMES[cart] };
