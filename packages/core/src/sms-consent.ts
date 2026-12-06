// The SMS opt-in (D-285, D-287, D-288): the optional mobile number and TWO consent boxes, each unchecked by default
// and never required, for the "Amplified Impact Updates" text program (Terms Section 19, Privacy Section 6). Every
// form that collects a number shows the two boxes, reminders first: /learn/account's Profile card (D-285), the
// December waitlist on /ai101 (D-287) and the AI Accelerator's pre-checkout page (D-288), each named in `SMS_FORMS`.
//
// TWO BOXES (D-288). Twilio refused the one combined box (error 30913: marketing and informational consent must
// be separate), so Connor split it: box 1 (`program`) is session reminders, replay links and program updates;
// box 2 (`marketing`) is occasional offers and promotions. Each is its own consent with its own proof, its own
// opt-out and its own GoHighLevel tag, and neither depends on the other.
//
// ONE COPY OF THE WORDS. The forms show `SMS_OPTIN.program`, `SMS_OPTIN.marketing` and `SMS_OPTIN.footer`, and the
// API stores the same constants as each consent's proof, so the language on record is the language on screen by
// construction. A form sends back only `SMS_OPTIN.version`; a ticked box naming another version is refused (the
// page is out of date), never stored under words the person did not see.
//
// PURE. No clock, no fetch, no database: `smsConsentChange` decides what a save on /learn/account does and
// `smsFormRecord` what a public form records; the API and the forms run the same functions. The rules, from the
// campaign package's Section 5, Connor's scope change (Dec 4, 2026) and the split (Dec 5, 2026):
//
//   - Two boxes. Each is optional. Neither is ever required to sign up, buy, enroll or use the program, and
//     nothing else on the page depends on them.
//   - A box counts only with a number: a ticked box with no number is refused against the phone field.
//   - A consent is recorded only when its box is actively ticked and saved: the time, that box's words, their
//     version, the Terms/Privacy version, the form and the page.
//   - Unticking a box on /learn/account opts out of that box alone: its consent is cleared and the time is
//     recorded. Its last consent's proof stays on the row, since it covers any text sent before the opt-out.
//   - A consent given under the one-box words (`sms-optin-v1`, D-285 and D-287) stays what it was: a consent to
//     reminders and updates, recorded as box 1 with the v1 words as its proof. It is never read as box 2.

/** Box 1, verbatim: Connor's wording for the informational program (Dec 5, 2026). No links. */
export const SMS_PROGRAM_TEXT =
  'Yes, text me session reminders, replay links, and program updates from Amplified Impact at the number provided. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase.';

/** Box 2, verbatim: Connor's wording for offers and promotions (Dec 5, 2026). No links. */
export const SMS_MARKETING_TEXT =
  'Yes, also text me occasional offers and promotions from Amplified Impact. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out. Consent is not a condition of purchase.';

/** Under both boxes, verbatim. "Privacy Policy" and "Terms" are links (`SMS_OPTIN.links`). */
export const SMS_OPTIN_FOOTER = 'See our Privacy Policy and Terms.';

/** The two boxes, in the order every form shows them: reminders first. */
export const SMS_BOXES = ['program', 'marketing'] as const;
export type SmsBox = (typeof SMS_BOXES)[number];

/**
 * Every form that shows the boxes, by the id its consents record as their source (`source_form`). A new form
 * that collects a number gets an id here and shows the same two boxes, with the same words and links.
 */
export const SMS_FORMS = {
  /** /learn/account's Profile card (D-285), for signed-in learners. */
  learnAccount: 'learn-account-profile',
  /** The December waitlist on /ai101 (D-287), public. */
  ai101Waitlist: 'ai101-waitlist',
  /**
   * The pre-checkout page before every Payment Link (D-288 for the AI Accelerator, D-289 for every cart and the
   * $37 skill), public. Each row also names its cart (`cart`).
   */
  checkout: 'pre-checkout',
} as const;
export type SmsForm = (typeof SMS_FORMS)[keyof typeof SMS_FORMS];

/** The one-box wording's version (D-285, D-287): what consents recorded before the split name. Never shown again. */
export const SMS_OPTIN_V1 = 'sms-optin-v1';

export const SMS_OPTIN = {
  /**
   * Bumped whenever any of the words change in any way, so each stored consent names the words it agreed to.
   * v1 was the one combined box; v2 is the two boxes and the footer below.
   */
  version: 'sms-optin-v2',
  program: SMS_PROGRAM_TEXT,
  marketing: SMS_MARKETING_TEXT,
  footer: SMS_OPTIN_FOOTER,
  /** The form `smsConsentChange` saves for: the learner's Account page, its Profile card. */
  form: SMS_FORMS.learnAccount,
  /** The words inside `footer` the forms draw as links, in the order they appear, and where each goes. */
  links: [
    { text: 'Privacy Policy', href: 'https://www.amplifiedimpact.io/privacy' },
    { text: 'Terms', href: 'https://www.amplifiedimpact.io/terms' },
  ],
} as const;

/** A box's words, exactly as the forms show them. */
export const smsBoxText = (box: SmsBox): string => SMS_OPTIN[box];

/** A run of the footer's words: plain text, or one of the linked phrases with its address. */
export interface SmsConsentPart {
  text: string;
  href: string | null;
}

/**
 * The footer as runs of text and links, for any form to draw: "Privacy Policy" and "Terms" link to their pages,
 * in that order. Joined back together, the runs are `text` exactly.
 */
export function smsConsentParts(
  text: string = SMS_OPTIN.footer,
  links: readonly { text: string; href: string }[] = SMS_OPTIN.links,
): SmsConsentPart[] {
  const parts: SmsConsentPart[] = [];
  let rest = text;
  for (const link of links) {
    const at = rest.indexOf(link.text);
    if (at < 0) continue;
    if (at > 0) parts.push({ text: rest.slice(0, at), href: null });
    parts.push({ text: link.text, href: link.href });
    rest = rest.slice(at + link.text.length);
  }
  if (rest) parts.push({ text: rest, href: null });
  return parts;
}

/** The field's words, the same as the /ai101 form's phone field and its two errors. */
export const SMS_FIELD = {
  label: 'Mobile number (optional)',
  invalid: 'Enter a valid mobile number.',
  needed: 'Add your mobile number to get texts.',
  stale: 'This page is out of date. Reload it and try again.',
} as const;

/** The longest number the field takes: room for spaces, dashes and a country code, as on /ai101. */
export const SMS_PHONE_MAX = 24;

/**
 * A typed number as E.164, or null when it isn't one. The same rule as the /ai101 form's
 * (`normalizePhone` in apps/api/src/routes/ai101.ts): a leading `+` keeps its digits (8 to 15 of them),
 * ten digits are a US number, and eleven starting with 1 are a US number with its country code.
 */
export function normalizeSmsPhone(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length > SMS_PHONE_MAX) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits[0] === '1') return `+${digits}`;
  return null;
}

/** "(801) 555-0134" for a US number, the E.164 itself for any other. */
export function formatSmsPhone(e164: string): string {
  const us = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return us ? `(${us[1]}) ${us[2]}-${us[3]}` : e164;
}

/** One box's record for one learner. Every instant is epoch ms. */
export interface SmsBoxRecord {
  consent: boolean;
  /** The last consent's proof: when, the box's words and their version, the policy version, the form and page. */
  consentAt: number | null;
  consentText: string | null;
  consentTextVersion: string | null;
  termsVersion: string | null;
  sourceForm: string | null;
  sourceUrl: string | null;
  /** When this box's consent was last withdrawn, and how (this form's id; a later STOP reply would name its own). */
  optedOutAt: number | null;
  optOutSource: string | null;
}

/** What is on record for one learner: the number, and each box on its own. */
export interface SmsConsentState {
  /** E.164, or null. Kept with or without consent; it reaches GoHighLevel only with a consent. */
  phone: string | null;
  program: SmsBoxRecord;
  marketing: SmsBoxRecord;
}

export const NO_SMS_BOX: SmsBoxRecord = {
  consent: false,
  consentAt: null,
  consentText: null,
  consentTextVersion: null,
  termsVersion: null,
  sourceForm: null,
  sourceUrl: null,
  optedOutAt: null,
  optOutSource: null,
};

export const NO_SMS_CONSENT: SmsConsentState = { phone: null, program: NO_SMS_BOX, marketing: NO_SMS_BOX };

/** What a form sends: the number as typed, each box, and the version of the words it showed. */
export interface SmsConsentInput {
  phone: string;
  program: boolean;
  marketing: boolean;
  version: string | null;
}

export interface SmsConsentContext {
  now: number;
  /** The page the form was on, origin and path only. */
  sourceUrl: string;
  /** The Terms of Service and Privacy Policy version in force (`TERMS_VERSION`). */
  termsVersion: string | null;
}

/** An entry in the append-only history: a box's consent given or withdrawn, or the number changed (no box). */
export type SmsConsentEvent = 'opt_in' | 'opt_out' | 'phone';
export interface SmsConsentStep {
  kind: SmsConsentEvent;
  box: SmsBox | null;
}

export type SmsConsentChange =
  | { kind: 'invalid'; field: 'phone' | 'consent'; error: string }
  | { kind: 'unchanged'; state: SmsConsentState }
  /** `ghl`: whether GoHighLevel's copy changes (any opt-in or opt-out), so the sync must run again. */
  | { kind: 'changed'; state: SmsConsentState; steps: SmsConsentStep[]; ghl: boolean };

/** One box's consent proof: when, its words and their version, the policy version, the form and the page. */
export interface SmsBoxProof {
  consentAt: number;
  consentText: string;
  consentTextVersion: string;
  termsVersion: string | null;
  sourceForm: SmsForm;
  sourceUrl: string;
}

/** The proof of `box` ticked now on `form`. One builder for every form and both boxes. */
export function smsBoxProof(box: SmsBox, ctx: SmsConsentContext, form: SmsForm): SmsBoxProof {
  return {
    consentAt: ctx.now,
    consentText: smsBoxText(box),
    consentTextVersion: SMS_OPTIN.version,
    termsVersion: ctx.termsVersion,
    sourceForm: form,
    sourceUrl: ctx.sourceUrl,
  };
}

/** What a form's number and boxes come to, before anything is stored. */
export type SmsBoxesVerdict =
  | { kind: 'invalid'; field: 'phone' | 'consent'; error: string }
  | { kind: 'valid'; phone: string | null; program: boolean; marketing: boolean };

/**
 * The rules every form shares: a typed number must be a real one; a ticked box needs a number; a ticked box counts
 * only for the words on screen now. Nothing ticked needs no number and no version, so a person can always go on.
 */
export function smsBoxesVerdict(input: SmsConsentInput): SmsBoxesVerdict {
  const typed = input.phone.trim();
  const phone = typed === '' ? null : normalizeSmsPhone(typed);
  if (typed !== '' && phone === null) return { kind: 'invalid', field: 'phone', error: SMS_FIELD.invalid };
  const any = input.program || input.marketing;
  if (any && phone === null) return { kind: 'invalid', field: 'phone', error: SMS_FIELD.needed };
  if (any && input.version !== SMS_OPTIN.version) return { kind: 'invalid', field: 'consent', error: SMS_FIELD.stale };
  return { kind: 'valid', phone, program: input.program, marketing: input.marketing };
}

/**
 * What a public form records for one submission (D-288): one row, whatever was ticked, so the boxes' tick rates
 * have their denominator. Each ticked box carries its own words; the time, version, policy, form and page are
 * the submission's. Nothing ticked records no consent at all.
 */
export interface SmsFormRecord {
  phone: string | null;
  programConsent: boolean;
  marketingConsent: boolean;
  programConsentText: string | null;
  marketingConsentText: string | null;
  consentAt: number;
  consentTextVersion: string;
  termsVersion: string | null;
  sourceForm: SmsForm;
  sourceUrl: string;
}

export function smsFormRecord(boxes: { phone: string | null; program: boolean; marketing: boolean }, ctx: SmsConsentContext, form: SmsForm): SmsFormRecord {
  // A box with no number is no consent: `smsBoxesVerdict` refuses it first, and this does not trust that alone.
  const program = boxes.program && boxes.phone !== null;
  const marketing = boxes.marketing && boxes.phone !== null;
  return {
    phone: boxes.phone,
    programConsent: program,
    marketingConsent: marketing,
    programConsentText: program ? SMS_OPTIN.program : null,
    marketingConsentText: marketing ? SMS_OPTIN.marketing : null,
    consentAt: ctx.now,
    consentTextVersion: SMS_OPTIN.version,
    termsVersion: ctx.termsVersion,
    sourceForm: form,
    sourceUrl: ctx.sourceUrl,
  };
}

/** What one save on /learn/account does to what is on record, box by box. */
export function smsConsentChange(prev: SmsConsentState | null, input: SmsConsentInput, ctx: SmsConsentContext): SmsConsentChange {
  const was = prev ?? NO_SMS_CONSENT;
  const verdict = smsBoxesVerdict(input);
  if (verdict.kind === 'invalid') return verdict;
  const { phone } = verdict;

  const steps: SmsConsentStep[] = [];
  const next: SmsConsentState = { phone, program: was.program, marketing: was.marketing };
  for (const box of SMS_BOXES) {
    const before = was[box];
    if (verdict[box] && phone !== null) {
      // Already opted in to this box at this number: the proof on record stands, and nothing is written.
      if (before.consent && was.phone === phone) continue;
      next[box] = { ...smsBoxProof(box, ctx, SMS_OPTIN.form), consent: true, optedOutAt: null, optOutSource: null };
      steps.push({ kind: 'opt_in', box });
    } else if (before.consent) {
      // Withdrawn: cleared, with the time. The last consent's proof stays (it covers what was already sent).
      next[box] = { ...before, consent: false, optedOutAt: ctx.now, optOutSource: SMS_OPTIN.form };
      steps.push({ kind: 'opt_out', box });
    }
  }
  if (steps.length) return { kind: 'changed', state: next, steps, ghl: true };
  if (was.phone === phone) return { kind: 'unchanged', state: was };
  // A number with no consent: kept on the row, and never sent anywhere.
  return { kind: 'changed', state: next, steps: [{ kind: 'phone', box: null }], ghl: false };
}
