// D-285, D-287, D-288: the SMS opt-in. The words are Connor's, verbatim (the split into two boxes after Twilio's
// error 30913); a save is decided here for the API and the forms alike.
import { describe, expect, it } from 'vitest';
import {
  NO_SMS_BOX,
  NO_SMS_CONSENT,
  SMS_BOXES,
  SMS_FIELD,
  SMS_FORMS,
  SMS_OPTIN,
  SMS_OPTIN_V1,
  formatSmsPhone,
  normalizeSmsPhone,
  smsBoxProof,
  smsBoxText,
  smsBoxesVerdict,
  smsConsentChange,
  smsConsentParts,
  smsFormRecord,
} from '../src/sms-consent';
import type { SmsConsentState } from '../src/sms-consent';

/** Connor's wording, typed out: the oracles `SMS_OPTIN` is held to. */
const BOX_1 =
  'Yes, text me session reminders, replay links, and program updates from Amplified Impact at the number provided. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase.';
const BOX_2 =
  'Yes, also text me occasional offers and promotions from Amplified Impact. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out. Consent is not a condition of purchase.';
const FOOTER = 'See our Privacy Policy and Terms.';

const T0 = Date.parse('2026-12-05T17:00:00Z');
const T1 = Date.parse('2026-12-06T17:00:00Z');
const PAGE = 'https://learn.amplifiedimpact.io/learn/account';
const ctx = (now = T0) => ({ now, sourceUrl: PAGE, termsVersion: '2026-12-05' });
const save = (phone: string, program: boolean, marketing: boolean, version: string | null = SMS_OPTIN.version) => ({ phone, program, marketing, version });

/** A box as `smsConsentChange` records an opt-in to it at `now`. */
const boxIn = (text: string, now = T0) => ({
  consent: true,
  consentAt: now,
  consentText: text,
  consentTextVersion: 'sms-optin-v2',
  termsVersion: '2026-12-05',
  sourceForm: 'learn-account-profile',
  sourceUrl: PAGE,
  optedOutAt: null,
  optOutSource: null,
});

function changed(r: ReturnType<typeof smsConsentChange>): SmsConsentState {
  if (r.kind !== 'changed') throw new Error(`expected a change, got ${r.kind}`);
  return r.state;
}

describe('the two boxes (D-288)', () => {
  it('are Connor’s wording, word for word, reminders first, under version sms-optin-v2', () => {
    expect(SMS_BOXES).toEqual(['program', 'marketing']);
    expect(SMS_OPTIN.program).toBe(BOX_1);
    expect(SMS_OPTIN.marketing).toBe(BOX_2);
    expect(smsBoxText('program')).toBe(BOX_1);
    expect(smsBoxText('marketing')).toBe(BOX_2);
    expect(SMS_OPTIN.version).toBe('sms-optin-v2');
    expect(SMS_OPTIN_V1).toBe('sms-optin-v1');
    for (const words of [BOX_1, BOX_2, FOOTER]) expect(words).not.toMatch(/—/);
  });

  it('keep "Privacy Policy" and "Terms" in the line under both boxes, linked to the www pages', () => {
    expect(SMS_OPTIN.footer).toBe(FOOTER);
    expect(SMS_OPTIN.links).toEqual([
      { text: 'Privacy Policy', href: 'https://www.amplifiedimpact.io/privacy' },
      { text: 'Terms', href: 'https://www.amplifiedimpact.io/terms' },
    ]);
    // Neither box's words carry a link: the links are the footer's alone.
    for (const words of [BOX_1, BOX_2]) for (const { text } of SMS_OPTIN.links) expect(words).not.toContain(text);
  });
});

describe('every form shows the same boxes (D-287, D-288)', () => {
  it('names each form that collects a number, the Account page first', () => {
    expect(SMS_FORMS).toEqual({ learnAccount: 'learn-account-profile', ai101Waitlist: 'ai101-waitlist', acceleratorCheckout: 'accelerator-checkout' });
    expect(SMS_OPTIN.form).toBe(SMS_FORMS.learnAccount);
  });

  it('splits the footer into text and the two links, which join back into the footer exactly', () => {
    const parts = smsConsentParts();
    expect(parts).toEqual([
      { text: 'See our ', href: null },
      { text: 'Privacy Policy', href: 'https://www.amplifiedimpact.io/privacy' },
      { text: ' and ', href: null },
      { text: 'Terms', href: 'https://www.amplifiedimpact.io/terms' },
      { text: '.', href: null },
    ]);
    expect(parts.map((p) => p.text).join('')).toBe(FOOTER);
  });

  it('keeps words with no links whole', () => {
    expect(smsConsentParts('No links here.', [{ text: 'Terms', href: 'https://x.example' }])).toEqual([{ text: 'No links here.', href: null }]);
  });

  it('builds the same proof for any form and box: the box’s words, their version, the policy version, the form and the page', () => {
    const page = 'https://www.amplifiedimpact.io/ai101';
    const c = { now: T0, sourceUrl: page, termsVersion: '2026-12-05' };
    expect(smsBoxProof('marketing', c, SMS_FORMS.ai101Waitlist)).toEqual({
      consentAt: T0,
      consentText: BOX_2,
      consentTextVersion: 'sms-optin-v2',
      termsVersion: '2026-12-05',
      sourceForm: 'ai101-waitlist',
      sourceUrl: page,
    });
    expect(smsBoxProof('program', c, SMS_FORMS.acceleratorCheckout).consentText).toBe(BOX_1);
  });
});

describe('smsBoxesVerdict: the rules every form shares', () => {
  it('nothing ticked and no number goes on: no number and no version needed', () => {
    expect(smsBoxesVerdict(save('', false, false, null))).toEqual({ kind: 'valid', phone: null, program: false, marketing: false });
    expect(smsBoxesVerdict(save('801 555 0134', false, false, null))).toEqual({ kind: 'valid', phone: '+18015550134', program: false, marketing: false });
  });

  it('either box needs a number, and the number must be one', () => {
    for (const [p, m] of [
      [true, false],
      [false, true],
      [true, true],
    ] as const) {
      expect(smsBoxesVerdict(save('', p, m))).toEqual({ kind: 'invalid', field: 'phone', error: SMS_FIELD.needed });
      expect(smsBoxesVerdict(save('555', p, m))).toEqual({ kind: 'invalid', field: 'phone', error: SMS_FIELD.invalid });
    }
    expect(smsBoxesVerdict(save('555', false, false))).toEqual({ kind: 'invalid', field: 'phone', error: SMS_FIELD.invalid });
  });

  it('either box counts only for the words on screen now', () => {
    for (const version of ['sms-optin-v1', null]) {
      expect(smsBoxesVerdict(save('8015550134', true, false, version))).toEqual({ kind: 'invalid', field: 'consent', error: SMS_FIELD.stale });
      expect(smsBoxesVerdict(save('8015550134', false, true, version))).toEqual({ kind: 'invalid', field: 'consent', error: SMS_FIELD.stale });
    }
  });

  it('keeps each box as ticked: neither implies the other', () => {
    expect(smsBoxesVerdict(save('8015550134', false, true))).toEqual({ kind: 'valid', phone: '+18015550134', program: false, marketing: true });
    expect(smsBoxesVerdict(save('8015550134', true, false))).toEqual({ kind: 'valid', phone: '+18015550134', program: true, marketing: false });
  });
});

describe('smsFormRecord: one row per public submission', () => {
  const c = { now: T0, sourceUrl: 'https://www.amplifiedimpact.io/accelerator/checkout', termsVersion: '2026-12-05' };

  it('records each ticked box with its own words, and the submission’s time, version, policy, form and page', () => {
    expect(smsFormRecord({ phone: '+18015550134', program: true, marketing: true }, c, SMS_FORMS.acceleratorCheckout)).toEqual({
      phone: '+18015550134',
      programConsent: true,
      marketingConsent: true,
      programConsentText: BOX_1,
      marketingConsentText: BOX_2,
      consentAt: T0,
      consentTextVersion: 'sms-optin-v2',
      termsVersion: '2026-12-05',
      sourceForm: 'accelerator-checkout',
      sourceUrl: c.sourceUrl,
    });
    expect(smsFormRecord({ phone: '+18015550134', program: false, marketing: true }, c, SMS_FORMS.ai101Waitlist)).toMatchObject({
      programConsent: false,
      programConsentText: null,
      marketingConsent: true,
      marketingConsentText: BOX_2,
    });
  });

  it('nothing ticked is a row with no consent, so the rates have their denominator', () => {
    expect(smsFormRecord({ phone: null, program: false, marketing: false }, c, SMS_FORMS.acceleratorCheckout)).toMatchObject({
      phone: null,
      programConsent: false,
      marketingConsent: false,
      programConsentText: null,
      marketingConsentText: null,
    });
  });

  it('a box with no number is never a consent, whatever the caller says', () => {
    expect(smsFormRecord({ phone: null, program: true, marketing: true }, c, SMS_FORMS.acceleratorCheckout)).toMatchObject({
      programConsent: false,
      marketingConsent: false,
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

describe('smsConsentChange (/learn/account)', () => {
  it('box 1 alone: its proof, box 2 untouched', () => {
    expect(smsConsentChange(null, save('801-555-0134', true, false), ctx())).toEqual({
      kind: 'changed',
      steps: [{ kind: 'opt_in', box: 'program' }],
      ghl: true,
      state: { phone: '+18015550134', program: boxIn(BOX_1), marketing: NO_SMS_BOX },
    });
  });

  it('box 2 alone: its proof, box 1 untouched', () => {
    expect(smsConsentChange(null, save('801-555-0134', false, true), ctx())).toEqual({
      kind: 'changed',
      steps: [{ kind: 'opt_in', box: 'marketing' }],
      ghl: true,
      state: { phone: '+18015550134', program: NO_SMS_BOX, marketing: boxIn(BOX_2) },
    });
  });

  it('both boxes: two consents, each with its own words', () => {
    const r = smsConsentChange(null, save('801-555-0134', true, true), ctx());
    expect(r).toEqual({
      kind: 'changed',
      steps: [
        { kind: 'opt_in', box: 'program' },
        { kind: 'opt_in', box: 'marketing' },
      ],
      ghl: true,
      state: { phone: '+18015550134', program: boxIn(BOX_1), marketing: boxIn(BOX_2) },
    });
  });

  it('refuses a ticked box without a number, a bad number, or older words', () => {
    expect(smsConsentChange(null, save('', false, true), ctx())).toEqual({ kind: 'invalid', field: 'phone', error: SMS_FIELD.needed });
    expect(smsConsentChange(null, save('555', true, false), ctx())).toEqual({ kind: 'invalid', field: 'phone', error: SMS_FIELD.invalid });
    expect(smsConsentChange(null, save('8015550134', true, false, 'sms-optin-v1'), ctx())).toEqual({ kind: 'invalid', field: 'consent', error: SMS_FIELD.stale });
  });

  it('a number with neither box ticked is kept, not consented, and does not reach GoHighLevel', () => {
    const r = smsConsentChange(null, save('8015550134', false, false), ctx());
    expect(r).toEqual({ kind: 'changed', steps: [{ kind: 'phone', box: null }], ghl: false, state: { ...NO_SMS_CONSENT, phone: '+18015550134' } });
    expect(smsConsentChange(changed(r), save('(801) 555-0134', false, false, null), ctx(T1))).toEqual({ kind: 'unchanged', state: changed(r) });
  });

  it('saving the same boxes again keeps the first proofs', () => {
    const first = changed(smsConsentChange(null, save('801-555-0134', true, true), ctx()));
    expect(smsConsentChange(first, save('+1 801 555 0134', true, true), ctx(T1))).toEqual({ kind: 'unchanged', state: first });
  });

  it('adding box 2 later records box 2 alone; box 1’s proof stands', () => {
    const first = changed(smsConsentChange(null, save('801-555-0134', true, false), ctx()));
    const r = smsConsentChange(first, save('801-555-0134', true, true), ctx(T1));
    expect(r).toEqual({ kind: 'changed', steps: [{ kind: 'opt_in', box: 'marketing' }], ghl: true, state: { ...first, marketing: boxIn(BOX_2, T1) } });
  });

  it('unticking box 2 opts out of box 2 alone: cleared, the time recorded, its last proof kept; box 1 stays', () => {
    const first = changed(smsConsentChange(null, save('801-555-0134', true, true), ctx()));
    const r = smsConsentChange(first, save('801-555-0134', true, false), ctx(T1));
    expect(r).toEqual({
      kind: 'changed',
      steps: [{ kind: 'opt_out', box: 'marketing' }],
      ghl: true,
      state: { ...first, marketing: { ...first.marketing, consent: false, optedOutAt: T1, optOutSource: 'learn-account-profile' } },
    });
  });

  it('unticking box 1 opts out of box 1 alone, even from a page with older words (an opt-out is never refused)', () => {
    const first = changed(smsConsentChange(null, save('801-555-0134', true, true), ctx()));
    // A tab from before the split sends no `marketing`: the API reads that as unticked, so the old one box
    // (which covered both) withdraws both. Here box 2 is sent ticked, so only box 1 goes.
    const r = smsConsentChange(first, { ...save('801-555-0134', false, false, 'sms-optin-v1') }, ctx(T1));
    expect(r).toMatchObject({ kind: 'changed', steps: [{ kind: 'opt_out', box: 'program' }, { kind: 'opt_out', box: 'marketing' }], ghl: true });
    const one = smsConsentChange(first, save('801-555-0134', false, true), ctx(T1));
    expect(one).toEqual({
      kind: 'changed',
      steps: [{ kind: 'opt_out', box: 'program' }],
      ghl: true,
      state: { ...first, program: { ...first.program, consent: false, optedOutAt: T1, optOutSource: 'learn-account-profile' } },
    });
  });

  it('a new number with a box still ticked is a new consent to that box at the new number', () => {
    const first = changed(smsConsentChange(null, save('801-555-0134', true, false), ctx()));
    const r = smsConsentChange(first, save('385-555-0199', true, false), ctx(T1));
    expect(r).toEqual({ kind: 'changed', steps: [{ kind: 'opt_in', box: 'program' }], ghl: true, state: { phone: '+13855550199', program: boxIn(BOX_1, T1), marketing: NO_SMS_BOX } });
  });

  it('clearing the number and both boxes opts out of each box that was on', () => {
    const first = changed(smsConsentChange(null, save('801-555-0134', true, false), ctx()));
    expect(smsConsentChange(first, save('  ', false, false, null), ctx(T1))).toMatchObject({
      kind: 'changed',
      steps: [{ kind: 'opt_out', box: 'program' }],
      state: { phone: null, program: { consent: false, optedOutAt: T1, consentAt: T0 }, marketing: NO_SMS_BOX },
    });
  });

  it('opting in again after an opt-out clears that box’s opt-out', () => {
    const first = changed(smsConsentChange(null, save('801-555-0134', false, true), ctx()));
    const out = changed(smsConsentChange(first, save('', false, false, null), ctx(T1)));
    expect(smsConsentChange(out, save('801-555-0134', false, true), ctx(T1 + 1000))).toMatchObject({
      kind: 'changed',
      steps: [{ kind: 'opt_in', box: 'marketing' }],
      state: { marketing: { consent: true, consentAt: T1 + 1000, optedOutAt: null, optOutSource: null } },
    });
  });

  it('a consent given under the one box (v1) stands as box 1: saved again with box 1 ticked, nothing is rewritten', () => {
    const v1: SmsConsentState = {
      phone: '+18015550134',
      program: { ...boxIn('the v1 words'), consentTextVersion: 'sms-optin-v1' },
      marketing: NO_SMS_BOX,
    };
    expect(smsConsentChange(v1, save('8015550134', true, false), ctx(T1))).toEqual({ kind: 'unchanged', state: v1 });
    // Ticking box 2 for the first time records box 2 under v2, and leaves box 1's v1 proof as it is.
    expect(smsConsentChange(v1, save('8015550134', true, true), ctx(T1))).toEqual({
      kind: 'changed',
      steps: [{ kind: 'opt_in', box: 'marketing' }],
      ghl: true,
      state: { ...v1, marketing: boxIn(BOX_2, T1) },
    });
  });
});
