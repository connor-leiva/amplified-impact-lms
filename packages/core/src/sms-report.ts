// The SMS tick-rate report (D-288): how often each of the two boxes is ticked, by the form it was ticked on.
// Connor reads it at `GET /api/console/sms/opt-ins` (Owner and Admin, `ops.read`); the API counts the rows and this
// turns the counts into the report, so the arithmetic is said once and tested without a database.
//
// WHAT A ROW COUNTS. On the public forms (`sms_form_consents`: the /ai101 waitlist and the pre-checkout page in
// front of every Payment Link, D-289) a row is one submission, and each box's count is how many of those submissions ticked it. On
// /learn/account (`sms_consents`) a row is one learner who has saved the SMS section, and each box's count is how
// many of them are opted in to it now (an opt-out since takes them off). `basis` says which.
//
// THE PRE-CHECKOUT PAGE BY PRODUCT (D-289). Its rows also name their cart, so its source carries the same counts per
// cart (`carts`), in the order the page sells them.
//
// PURE. No clock, no database.

import { SMS_FORMS } from './sms-consent';
import type { SmsForm } from './sms-consent';
import { CHECKOUT_CARTS } from './offer-checkout';

/** What the database hands over: one source and wording version's counts. */
export interface SmsTickCounts {
  source: string;
  /** The wording version the row names (`SMS_OPTIN.version` when it was saved); null when no box was ever ticked. */
  version: string | null;
  /** The pre-checkout page's cart (D-289); null or absent for every other form. */
  cart?: string | null;
  /** Submissions (a public form) or learners (/learn/account). */
  rows: number;
  /** Rows with a mobile number. */
  withPhone: number;
  /** Rows with box 1 (session reminders, replay links and program updates) ticked. */
  program: number;
  /** Rows with box 2 (offers and promotions) ticked. */
  marketing: number;
  /** Rows with both ticked. */
  both: number;
  /** Rows linked to an order (the pre-checkout page's, once Stripe reports the payment); 0 elsewhere. */
  orders: number;
  /**
   * Rows linked to a completed Stripe checkout (D-289): an order, or a $37 skill purchase, which is not an order. 0
   * elsewhere.
   */
  checkouts: number;
}

export interface SmsTickTotals extends Omit<SmsTickCounts, 'source' | 'version' | 'cart'> {
  /** Box 1's tick rate: `program` as a percent of `rows`, to one decimal. Null with no rows. */
  programPercent: number | null;
  /** Box 2's tick rate, the same way. */
  marketingPercent: number | null;
}

export interface SmsTickVersion extends SmsTickTotals {
  version: string | null;
}

export interface SmsTickCart extends SmsTickTotals {
  cart: string;
}

export interface SmsTickSource extends SmsTickTotals {
  source: string;
  /** What a row is here: one submission of a public form, or one learner on /learn/account. */
  basis: 'submissions' | 'learners';
  /** The same counts, by wording version, newest first. */
  versions: SmsTickVersion[];
  /** The pre-checkout page's counts by cart, in the order the page sells them (D-289). Empty for every other form. */
  carts: SmsTickCart[];
}

export interface SmsTickReport {
  /** When the counts were read (ms since the epoch). */
  asOf: number;
  sources: SmsTickSource[];
  /** The public forms' submissions added up. /learn/account counts learners, not submissions, so it is left out. */
  formTotals: SmsTickTotals;
}

const SOURCE_ORDER: readonly string[] = [SMS_FORMS.checkout, SMS_FORMS.ai101Waitlist, SMS_FORMS.learnAccount];

const percent = (n: number, of: number): number | null => (of > 0 ? Math.round((n / of) * 1000) / 10 : null);

const EMPTY = { rows: 0, withPhone: 0, program: 0, marketing: 0, both: 0, orders: 0, checkouts: 0 };

function add(a: typeof EMPTY, b: typeof EMPTY): typeof EMPTY {
  return {
    rows: a.rows + b.rows,
    withPhone: a.withPhone + b.withPhone,
    program: a.program + b.program,
    marketing: a.marketing + b.marketing,
    both: a.both + b.both,
    orders: a.orders + b.orders,
    checkouts: a.checkouts + b.checkouts,
  };
}

function totals(c: typeof EMPTY): SmsTickTotals {
  return { ...c, programPercent: percent(c.program, c.rows), marketingPercent: percent(c.marketing, c.rows) };
}

const counts = (r: SmsTickCounts): typeof EMPTY => ({
  rows: r.rows,
  withPhone: r.withPhone,
  program: r.program,
  marketing: r.marketing,
  both: r.both,
  orders: r.orders,
  checkouts: r.checkouts,
});

/** The page's carts in the order it sells them, then any other cart by name. */
function byCart(a: string, b: string): number {
  const order = CHECKOUT_CARTS as readonly string[];
  const ia = order.indexOf(a);
  const ib = order.indexOf(b);
  if (ia !== ib) return (ia === -1 ? order.length : ia) - (ib === -1 ? order.length : ib);
  return a.localeCompare(b);
}

/** Newest wording first (`sms-optin-v2` before `sms-optin-v1`), then a row with no version. */
function byVersion(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b.localeCompare(a, 'en', { numeric: true });
}

function bySource(a: string, b: string): number {
  const ia = SOURCE_ORDER.indexOf(a);
  const ib = SOURCE_ORDER.indexOf(b);
  if (ia !== ib) return (ia === -1 ? SOURCE_ORDER.length : ia) - (ib === -1 ? SOURCE_ORDER.length : ib);
  return a.localeCompare(b);
}

/** The report from the database's counts. Every form in `SMS_FORMS` is listed, with zeros when nobody has used it. */
export function smsTickReport(rows: readonly SmsTickCounts[], asOf: number): SmsTickReport {
  const grouped = new Map<string, SmsTickCounts[]>();
  for (const source of SOURCE_ORDER) grouped.set(source, []);
  for (const r of rows) grouped.set(r.source, [...(grouped.get(r.source) ?? []), r]);

  const sources: SmsTickSource[] = [...grouped.keys()].sort(bySource).map((source) => {
    const list = grouped.get(source) ?? [];
    const merged = new Map<string | null, typeof EMPTY>();
    for (const r of list) merged.set(r.version, add(merged.get(r.version) ?? EMPTY, counts(r)));
    const versions = [...merged.keys()].sort(byVersion).map((version) => ({ version, ...totals(merged.get(version) ?? EMPTY) }));
    const byCartCounts = new Map<string, typeof EMPTY>();
    for (const r of list) if (r.cart) byCartCounts.set(r.cart, add(byCartCounts.get(r.cart) ?? EMPTY, counts(r)));
    const carts = [...byCartCounts.keys()].sort(byCart).map((cart) => ({ cart, ...totals(byCartCounts.get(cart) ?? EMPTY) }));
    const sum = list.reduce((acc, r) => add(acc, counts(r)), EMPTY);
    const basis = source === (SMS_FORMS.learnAccount satisfies SmsForm) ? ('learners' as const) : ('submissions' as const);
    return { source, basis, ...totals(sum), versions, carts };
  });

  const formTotals = totals(
    sources.filter((s) => s.basis === 'submissions').reduce((acc, s) => add(acc, counts({ ...s, version: null })), EMPTY),
  );
  return { asOf, sources, formTotals };
}
