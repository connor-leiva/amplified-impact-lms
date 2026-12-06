// D-290: the opt-in confirmation's exact words, what a reply means, and how a delivery status moves.
import { describe, expect, it } from 'vitest';
import {
  SMS_CONFIRM_BOTH,
  SMS_CONFIRM_MARKETING,
  SMS_CONFIRM_PROGRAM,
  SMS_START_KEYWORDS,
  SMS_STOP_KEYWORDS,
  confirmBoxList,
  maskSmsPhone,
  nextTwilioStatus,
  normalizeSmsKeyword,
  smsConfirmationText,
  smsKeyword,
} from '../src/sms-messaging';

/** Connor's words (Dec 6, 2026), typed out character for character: the oracles the constants are held to. */
const BOX_1_ONLY =
  "Amplified Impact: You're opted in to session reminders, replay links, and program updates. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.";
const BOX_2_ONLY =
  "Amplified Impact: You're opted in to occasional offers and promotions. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.";
const BOTH =
  "Amplified Impact: You're opted in to session reminders, replay links, program updates, and occasional offers and promotions. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.";

describe('the opt-in confirmation (D-290)', () => {
  it('is Connor’s text, character for character, for each set of boxes', () => {
    expect(SMS_CONFIRM_PROGRAM).toBe(BOX_1_ONLY);
    expect(SMS_CONFIRM_MARKETING).toBe(BOX_2_ONLY);
    expect(SMS_CONFIRM_BOTH).toBe(BOTH);
    expect(smsConfirmationText({ program: true, marketing: false })).toBe(BOX_1_ONLY);
    expect(smsConfirmationText({ program: false, marketing: true })).toBe(BOX_2_ONLY);
    expect(smsConfirmationText({ program: true, marketing: true })).toBe(BOTH);
  });

  it('is nothing at all when no box is newly ticked', () => {
    expect(smsConfirmationText({ program: false, marketing: false })).toBeNull();
  });

  it('uses a straight apostrophe, so every character is in the GSM-7 alphabet', () => {
    const gsm7 = /^[A-Za-z0-9 @£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà]*$/;
    for (const text of [BOX_1_ONLY, BOX_2_ONLY, BOTH]) {
      expect(text).toMatch(gsm7);
      expect(text).not.toContain('’');
    }
  });

  it('lists its boxes in the forms’ order', () => {
    expect(confirmBoxList({ program: true, marketing: true })).toEqual(['program', 'marketing']);
    expect(confirmBoxList({ program: false, marketing: true })).toEqual(['marketing']);
    expect(confirmBoxList({ program: false, marketing: false })).toEqual([]);
  });
});

describe('what a reply means (D-290)', () => {
  it('reads every STOP word, in any case and with spaces or punctuation around it, as an opt-out', () => {
    expect([...SMS_STOP_KEYWORDS]).toEqual(['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'REVOKE', 'OPT OUT']);
    for (const word of SMS_STOP_KEYWORDS) {
      expect(smsKeyword(word)).toEqual({ kind: 'stop', keyword: word });
      expect(smsKeyword(`  ${word.toLowerCase()}. `)).toEqual({ kind: 'stop', keyword: word });
    }
    expect(smsKeyword('opt   out!')).toEqual({ kind: 'stop', keyword: 'OPT OUT' });
    expect(smsKeyword('Stop')).toEqual({ kind: 'stop', keyword: 'STOP' });
  });

  it('reads START, YES and UNSTOP as an opt-in', () => {
    expect([...SMS_START_KEYWORDS]).toEqual(['START', 'YES', 'UNSTOP']);
    for (const word of SMS_START_KEYWORDS) expect(smsKeyword(word.toLowerCase())).toEqual({ kind: 'start', keyword: word });
  });

  it('is a keyword only as the whole message', () => {
    for (const body of ['please stop', 'stop texting me so much', 'yes please', 'I want to opt out of offers', 'STOP STOP', 'OPT-OUT', '']) {
      expect(smsKeyword(body)).toBeNull();
    }
    expect(smsKeyword(null)).toBeNull();
    expect(smsKeyword(undefined)).toBeNull();
  });

  it('leaves HELP to Twilio', () => {
    expect(smsKeyword('HELP')).toBeNull();
    expect(smsKeyword('HELP', 'HELP')).toBeNull();
    expect(smsKeyword('INFO', 'HELP')).toBeNull();
  });

  it('follows Twilio’s OptOutType when it says what it did, even for a word of its own', () => {
    expect(smsKeyword('STOP', 'STOP')).toEqual({ kind: 'stop', keyword: 'STOP' });
    expect(smsKeyword('ARRET', 'STOP')).toEqual({ kind: 'stop', keyword: 'STOP' });
    expect(smsKeyword('unstop', 'START')).toEqual({ kind: 'start', keyword: 'UNSTOP' });
    expect(smsKeyword('SUBSCRIBE', 'start')).toEqual({ kind: 'start', keyword: 'START' });
  });

  it('normalizes a reply the way it is compared', () => {
    expect(normalizeSmsKeyword('  "opt \t out"  ')).toBe('OPT OUT');
    expect(normalizeSmsKeyword('Stop!!!')).toBe('STOP');
    expect(normalizeSmsKeyword('‘yes’')).toBe('YES');
  });
});

describe('masking a number for the log (D-290)', () => {
  it('keeps only the last four digits', () => {
    expect(maskSmsPhone('+18015550134')).toBe('***0134');
    expect(maskSmsPhone('+447700900123')).toBe('***0123');
    expect(maskSmsPhone('12')).toBe('***');
    expect(maskSmsPhone(null)).toBe('***');
    expect(maskSmsPhone('+18015550134')).not.toContain('801555');
  });
});

describe('a delivery status only moves forward (D-290)', () => {
  it('takes a later status and keeps a later one already there', () => {
    expect(nextTwilioStatus(null, 'queued')).toBe('queued');
    expect(nextTwilioStatus('accepted', 'queued')).toBe('queued');
    expect(nextTwilioStatus('queued', 'sent')).toBe('sent');
    expect(nextTwilioStatus('sent', 'delivered')).toBe('delivered');
    expect(nextTwilioStatus('delivered', 'sent')).toBe('delivered');
    expect(nextTwilioStatus('delivered', 'queued')).toBe('delivered');
    expect(nextTwilioStatus('sent', 'undelivered')).toBe('undelivered');
    expect(nextTwilioStatus('delivered', 'read')).toBe('read');
  });

  it('ignores a status it does not know, unless there is none yet', () => {
    expect(nextTwilioStatus('sent', 'something-new')).toBe('sent');
    expect(nextTwilioStatus(null, 'something-new')).toBeNull();
    expect(nextTwilioStatus('weird', 'sent')).toBe('sent');
  });
});
