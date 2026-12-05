// D-285: the learner's SMS opt-in. The words are Connor's, verbatim (the scope change that put offers in the
// campaign); a save is decided here for the API and the form alike.
import { describe, expect, it } from 'vitest';
import { NO_SMS_CONSENT, SMS_FIELD, SMS_FORMS, SMS_OPTIN, formatSmsPhone, normalizeSmsPhone, smsConsentChange, smsConsentParts, smsConsentProof } from '../src/sms-consent';
import type { SmsConsentState } from '../src/sms-consent';

/** Connor's wording, typed out: the oracle `SMS_OPTIN.text` is held to. */
const CONNOR_TEXT =
  'Yes, text me session reminders, replay links, updates, and occasional offers and promotions from Amplified Impact at the number provided. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase. See our Privacy Policy and Terms.';

const T0 = Date.parse('2026-12-04T17:00:00Z');
const T1 = Date.parse('2026-12-05T17:00:00Z');
const ctx = (now = T0) => ({ now, sourceUrl: 'https://learn.amplifiedimpact.io/learn/account', termsVersion: '2026-12-04' });
const optIn = (phone = '801-555-0134') => ({ phone, consent: true, version: SMS_OPTIN.version });

describe('the consent words (D-285)', () => {
  it('are Connor’s wording, word for word, with "Privacy Policy" and "Terms" linked to the www pages', () => {
    expect(SMS_OPTIN.text).toBe(CONNOR_TEXT);
    expect(SMS_OPTIN.links).toEqual([
      { text: 'Privacy Policy', href: 'https://www.amplifiedimpact.io/privacy' },
      { text: 'Terms', href: 'https://www.amplifiedimpact.io/terms' },
    ]);
    // Each linked phrase appears once, in this order, so the form links the right words.
    let from = 0;
    for (const { text } of SMS_OPTIN.links) {
      expect(SMS_OPTIN.text.split(text)).toHaveLength(2);
      const at = SMS_OPTIN.text.indexOf(text, from);
      expect(at).toBeGreaterThanOrEqual(from);
      from = at + text.length;
    }
    expect(SMS_OPTIN.text).not.toMatch(/—/);
    expect(SMS_OPTIN.version).toBe('sms-optin-v1');
  });
});

describe('every form shows the same box (D-287)', () => {
  it('names each form that collects a number, the Account page first', () => {
    expect(SMS_FORMS).toEqual({ learnAccount: 'learn-account-profile', ai101Waitlist: 'ai101-waitlist' });
    expect(SMS_OPTIN.form).toBe(SMS_FORMS.learnAccount);
  });

  it('splits the words into text and the two links, which join back into the words exactly', () => {
    const parts = smsConsentParts();
    expect(parts.map((p) => p.text).join('')).toBe(CONNOR_TEXT);
    expect(parts.filter((p) => p.href !== null)).toEqual([
      { text: 'Privacy Policy', href: 'https://www.amplifiedimpact.io/privacy' },
      { text: 'Terms', href: 'https://www.amplifiedimpact.io/terms' },
    ]);
    expect(parts.at(-1)).toEqual({ text: '.', href: null });
  });

  it('keeps words with no links whole', () => {
    expect(smsConsentParts('No links here.', [{ text: 'Terms', href: 'https://x.example' }])).toEqual([{ text: 'No links here.', href: null }]);
  });

  it('builds the same proof for any form: the words, their version, the policy version, the form and the page', () => {
    const page = 'https://www.amplifiedimpact.io/ai101';
    expect(smsConsentProof('+18015550134', { now: T0, sourceUrl: page, termsVersion: '2026-12-04' }, SMS_FORMS.ai101Waitlist)).toEqual({
      phone: '+18015550134',
      consentAt: T0,
      consentText: CONNOR_TEXT,
      consentTextVersion: 'sms-optin-v1',
      termsVersion: '2026-12-04',
      sourceForm: 'ai101-waitlist',
      sourceUrl: page,
    });
  });
});

describe('normalizeSmsPhone', () => {
  it('takes US numbers with or without the country code, and + numbers of 8 to 15 digits', () => {
    expect(normalizeSmsPhone('(801) 555-0134')).toBe('+18015550134');
    expect(normalizeSmsPhone('1 801 555 0134')).toBe('+18015550134');
    expect(normalizeSmsPhone(' +44 20 7946 0958 ')).toBe('+442079460958');
  });
  it('refuses anything else', () => {
    for (const bad of ['555-0134', '+1234567', '+1234567890123456', '2 801 555 0134', 'call me', '+1 (801) 555-0134 ext. 1234 x'])
      expect(normalizeSmsPhone(bad)).toBeNull();
  });
});

describe('formatSmsPhone', () => {
  it('writes a US number as (801) 555-0134 and leaves any other as E.164', () => {
    expect(formatSmsPhone('+18015550134')).toBe('(801) 555-0134');
    expect(formatSmsPhone('+442079460958')).toBe('+442079460958');
  });
});

describe('smsConsentChange', () => {
  it('an opt-in records the number, the time, the words, their version, the policy version, the form and the page', () => {
    const r = smsConsentChange(null, optIn(), ctx());
    expect(r).toEqual({
      kind: 'changed',
      event: 'opt_in',
      ghl: true,
      state: {
        phone: '+18015550134',
        consent: true,
        consentAt: T0,
        consentText: CONNOR_TEXT,
        consentTextVersion: 'sms-optin-v1',
        termsVersion: '2026-12-04',
        sourceForm: 'learn-account-profile',
        sourceUrl: 'https://learn.amplifiedimpact.io/learn/account',
        optedOutAt: null,
        optOutSource: null,
      },
    });
  });

  it('the box counts only with a number, and the number must be one', () => {
    expect(smsConsentChange(null, optIn(''), ctx())).toEqual({ kind: 'invalid', field: 'phone', error: SMS_FIELD.needed });
    expect(smsConsentChange(null, optIn('555'), ctx())).toEqual({ kind: 'invalid', field: 'phone', error: SMS_FIELD.invalid });
    expect(smsConsentChange(null, { phone: '555', consent: false, version: null }, ctx())).toEqual({ kind: 'invalid', field: 'phone', error: SMS_FIELD.invalid });
  });

  it('refuses a consent to words other than the current ones', () => {
    expect(smsConsentChange(null, { ...optIn(), version: 'sms-optin-v0' }, ctx())).toEqual({ kind: 'invalid', field: 'consent', error: SMS_FIELD.stale });
    expect(smsConsentChange(null, { ...optIn(), version: null }, ctx())).toMatchObject({ kind: 'invalid', field: 'consent' });
  });

  it('a number with the box unchecked is kept, not consented, and does not reach GoHighLevel', () => {
    const r = smsConsentChange(null, { phone: '8015550134', consent: false, version: SMS_OPTIN.version }, ctx());
    expect(r).toEqual({ kind: 'changed', event: 'phone', ghl: false, state: { ...NO_SMS_CONSENT, phone: '+18015550134' } });
    if (r.kind !== 'changed') throw new Error('changed');
    expect(smsConsentChange(r.state, { phone: '(801) 555-0134', consent: false, version: null }, ctx(T1))).toEqual({ kind: 'unchanged', state: r.state });
  });

  it('saving the same opt-in again keeps the first proof', () => {
    const first = smsConsentChange(null, optIn(), ctx());
    if (first.kind !== 'changed') throw new Error('changed');
    expect(smsConsentChange(first.state, optIn('+1 801 555 0134'), ctx(T1))).toEqual({ kind: 'unchanged', state: first.state });
  });

  it('a new number with the box checked is a new consent', () => {
    const first = smsConsentChange(null, optIn(), ctx());
    if (first.kind !== 'changed') throw new Error('changed');
    const r = smsConsentChange(first.state, optIn('385-555-0199'), ctx(T1));
    expect(r).toMatchObject({ kind: 'changed', event: 'opt_in', ghl: true, state: { phone: '+13855550199', consentAt: T1 } });
  });

  it('unchecking the box opts out: consent cleared, the time recorded, the last proof kept', () => {
    const first = smsConsentChange(null, optIn(), ctx());
    if (first.kind !== 'changed') throw new Error('changed');
    const r = smsConsentChange(first.state, { phone: '801-555-0134', consent: false, version: SMS_OPTIN.version }, ctx(T1));
    const expected: SmsConsentState = { ...first.state, consent: false, optedOutAt: T1, optOutSource: 'learn-account-profile' };
    expect(r).toEqual({ kind: 'changed', event: 'opt_out', ghl: true, state: expected });
  });

  it('clearing the number opts out too', () => {
    const first = smsConsentChange(null, optIn(), ctx());
    if (first.kind !== 'changed') throw new Error('changed');
    expect(smsConsentChange(first.state, { phone: '  ', consent: false, version: null }, ctx(T1))).toMatchObject({
      kind: 'changed',
      event: 'opt_out',
      state: { phone: null, consent: false, optedOutAt: T1, consentAt: T0 },
    });
  });

  it('opting in again after an opt-out clears the opt-out', () => {
    const first = smsConsentChange(null, optIn(), ctx());
    if (first.kind !== 'changed') throw new Error('changed');
    const out = smsConsentChange(first.state, { phone: '', consent: false, version: null }, ctx(T1));
    if (out.kind !== 'changed') throw new Error('changed');
    const back = smsConsentChange(out.state, optIn(), ctx(T1 + 1000));
    expect(back).toMatchObject({ kind: 'changed', event: 'opt_in', state: { consent: true, consentAt: T1 + 1000, optedOutAt: null, optOutSource: null } });
  });
});
