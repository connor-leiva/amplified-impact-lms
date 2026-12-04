// A learner's SMS opt-in (D-279): the optional mobile number and the one consent box, unchecked by default, on
// /learn/account, for the "Amplified Impact Updates" text program (session reminders, replay links, updates,
// and occasional offers and promotions; Terms Section 19 and Privacy Section 6).
//
// ONE COPY OF THE WORDS. The web form shows `SMS_OPTIN.text` and the API stores the same constant as the
// consent's proof, so the language on record is the language on screen by construction. The form sends
// back only `SMS_OPTIN.version`; a save that names another version is refused (the page is out of date),
// never stored under words the learner did not see.
//
// PURE. No clock, no fetch, no database: `smsConsentChange` decides what a save does, and the API and the
// form both run it. The rules, from the campaign package's Section 5 and Connor's scope change (Dec 4, 2026):
//
//   - One box. Consent is optional. It is never required to sign up, buy, enroll or use the program, and
//     nothing else on the page depends on it.
//   - The box counts only with a number: checked with no number is refused against the phone field.
//   - Consent is recorded only when the box is actively checked and saved: the time, the words, their
//     version, the Terms/Privacy version, the form and the page.
//   - Unchecking it (or clearing the number) opts out: consent is cleared and the time is recorded.
//     The last consent's proof stays on the row, since it covers any text sent before the opt-out.

/**
 * The checkbox's words, verbatim: Connor's wording from the scope change that put marketing and offers in the
 * campaign (Dec 4, 2026). "Privacy Policy" and "Terms" are links (`SMS_OPTIN.links`); the rest is plain text.
 */
export const SMS_OPTIN_TEXT =
  'Yes, text me session reminders, replay links, updates, and occasional offers and promotions from Amplified Impact at the number provided. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase. See our Privacy Policy and Terms.';

export const SMS_OPTIN = {
  /**
   * Bumped whenever `text` changes in any way, so each stored consent names the words it agreed to. v1 is the
   * first wording that ships (the text above); the package's wording in this PR's first draft never shipped.
   */
  version: 'sms-optin-v1',
  text: SMS_OPTIN_TEXT,
  /** The form the box lives on: the learner's Account page, its Profile card. */
  form: 'learn-account-profile',
  /** The words inside `text` the form draws as links, in the order they appear, and where each goes. */
  links: [
    { text: 'Privacy Policy', href: 'https://www.amplifiedimpact.io/privacy' },
    { text: 'Terms', href: 'https://www.amplifiedimpact.io/terms' },
  ],
} as const;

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

/** What is on record for one learner. Every instant is epoch ms. */
export interface SmsConsentState {
  /** E.164, or null. Kept with or without consent; it reaches GoHighLevel only with consent. */
  phone: string | null;
  consent: boolean;
  /** The last consent's proof: when, the words and their version, the policy version, the form and page. */
  consentAt: number | null;
  consentText: string | null;
  consentTextVersion: string | null;
  termsVersion: string | null;
  sourceForm: string | null;
  sourceUrl: string | null;
  /** When consent was last withdrawn, and how (this form's id; a later STOP reply would name its own). */
  optedOutAt: number | null;
  optOutSource: string | null;
}

export const NO_SMS_CONSENT: SmsConsentState = {
  phone: null,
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

/** What the form sends: the number as typed, the box, and the version of the words it showed. */
export interface SmsConsentInput {
  phone: string;
  consent: boolean;
  version: string | null;
}

export interface SmsConsentContext {
  now: number;
  /** The page the form was on, origin and path only. */
  sourceUrl: string;
  /** The Terms of Service and Privacy Policy version in force (`TERMS_VERSION`). */
  termsVersion: string | null;
}

/** An entry in the append-only history: a consent given, a consent withdrawn, or a number changed. */
export type SmsConsentEvent = 'opt_in' | 'opt_out' | 'phone';

export type SmsConsentChange =
  | { kind: 'invalid'; field: 'phone' | 'consent'; error: string }
  | { kind: 'unchanged'; state: SmsConsentState }
  /** `ghl`: whether GoHighLevel's copy changes (an opt-in or an opt-out), so the sync must run again. */
  | { kind: 'changed'; state: SmsConsentState; event: SmsConsentEvent; ghl: boolean };

/** What one save does to what is on record. */
export function smsConsentChange(prev: SmsConsentState | null, input: SmsConsentInput, ctx: SmsConsentContext): SmsConsentChange {
  const was = prev ?? NO_SMS_CONSENT;
  const typed = input.phone.trim();
  const phone = typed === '' ? null : normalizeSmsPhone(typed);
  if (typed !== '' && phone === null) return { kind: 'invalid', field: 'phone', error: SMS_FIELD.invalid };
  if (input.consent && phone === null) return { kind: 'invalid', field: 'phone', error: SMS_FIELD.needed };
  if (input.consent && input.version !== SMS_OPTIN.version) return { kind: 'invalid', field: 'consent', error: SMS_FIELD.stale };

  if (input.consent) {
    // Already opted in at this number: the proof on record stands, and nothing is written.
    if (was.consent && was.phone === phone) return { kind: 'unchanged', state: was };
    return {
      kind: 'changed',
      event: 'opt_in',
      ghl: true,
      state: {
        phone,
        consent: true,
        consentAt: ctx.now,
        consentText: SMS_OPTIN.text,
        consentTextVersion: SMS_OPTIN.version,
        termsVersion: ctx.termsVersion,
        sourceForm: SMS_OPTIN.form,
        sourceUrl: ctx.sourceUrl,
        optedOutAt: null,
        optOutSource: null,
      },
    };
  }

  if (was.consent) {
    // Withdrawn: cleared, with the time. The last consent's proof stays (it covers what was already sent).
    return { kind: 'changed', event: 'opt_out', ghl: true, state: { ...was, phone, consent: false, optedOutAt: ctx.now, optOutSource: SMS_OPTIN.form } };
  }
  if (was.phone === phone) return { kind: 'unchanged', state: was };
  // A number with no consent: kept on the row, and never sent anywhere.
  return { kind: 'changed', event: 'phone', ghl: false, state: { ...was, phone } };
}
