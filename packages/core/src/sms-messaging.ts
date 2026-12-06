// The text program's own messages and keywords (D-290): the opt-in confirmation sent once per number per box, the
// STOP and START words a reply can carry, and how a delivery status may move. The consents themselves (the two
// boxes, their words and proof) are `@ai/core/sms-consent` (D-285, D-287, D-288); nothing here changes them.
//
// PURE. No clock, no fetch, no database: the API sends, records and answers Twilio; this decides what to say and
// what a reply means.
//
// THE CONFIRMATION. One text per submission that newly ticks at least one box, naming exactly the boxes it
// confirms: box 1 only, box 2 only, or both. The words are Connor's, character for character (Dec 6, 2026), with a
// straight apostrophe, so the whole text stays in the GSM-7 alphabet.
//
// THE KEYWORDS. A reply is a keyword only when it is the whole message: case, surrounding spaces and surrounding
// punctuation aside, as Twilio's Advanced Opt-Out reads it. Twilio sends its own STOP, START and HELP replies;
// the app sends none. When Twilio says what it did (`OptOutType`), that wins: its opt-out list is what decides
// whether a text can reach the number at all, so the app's record follows it.
//
// PRIVACY. `maskSmsPhone` is the only way a number appears in a log: its last four digits.

import type { SmsBox } from './sms-consent';

/** Box 1 alone, verbatim. */
export const SMS_CONFIRM_PROGRAM =
  "Amplified Impact: You're opted in to session reminders, replay links, and program updates. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.";

/** Box 2 alone, verbatim. */
export const SMS_CONFIRM_MARKETING =
  "Amplified Impact: You're opted in to occasional offers and promotions. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.";

/** Both boxes in one submission, verbatim. */
export const SMS_CONFIRM_BOTH =
  "Amplified Impact: You're opted in to session reminders, replay links, program updates, and occasional offers and promotions. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.";

/** Which boxes one confirmation covers. */
export interface SmsConfirmBoxes {
  program: boolean;
  marketing: boolean;
}

/** The confirmation for exactly these boxes, or null when it covers none (nothing to send). */
export function smsConfirmationText(boxes: SmsConfirmBoxes): string | null {
  if (boxes.program && boxes.marketing) return SMS_CONFIRM_BOTH;
  if (boxes.program) return SMS_CONFIRM_PROGRAM;
  if (boxes.marketing) return SMS_CONFIRM_MARKETING;
  return null;
}

/** The boxes as a list, in the order the forms show them. */
export const confirmBoxList = (boxes: SmsConfirmBoxes): SmsBox[] =>
  [boxes.program ? ('program' as const) : null, boxes.marketing ? ('marketing' as const) : null].filter((b): b is SmsBox => b !== null);

/** Replies that opt a number out of every text, of both kinds. */
export const SMS_STOP_KEYWORDS = ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'REVOKE', 'OPT OUT'] as const;

/** Replies that opt a number back in, to the kinds it consented to and no others. */
export const SMS_START_KEYWORDS = ['START', 'YES', 'UNSTOP'] as const;

export type SmsKeywordKind = 'stop' | 'start';

export interface SmsKeyword {
  kind: SmsKeywordKind;
  /** The keyword as matched (`STOP`, `OPT OUT`, …), or Twilio's `OptOutType` when only it says so. Never the raw body. */
  keyword: string;
}

/** A reply as a keyword reads: trimmed, upper case, one space between words, no punctuation around it. */
export function normalizeSmsKeyword(body: string): string {
  return body
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,!?;:'"()‘’“”-]+|[\s.,!?;:'"()‘’“”-]+$/g, '');
}

const STOPS: ReadonlySet<string> = new Set(SMS_STOP_KEYWORDS);
const STARTS: ReadonlySet<string> = new Set(SMS_START_KEYWORDS);

/**
 * What a reply means: a STOP word, a START word, or neither (null, including HELP, which Twilio answers). Twilio's
 * `OptOutType` (`STOP`, `START`, `HELP`) wins when it is there; otherwise the body must be one of the words above.
 */
export function smsKeyword(body: string | null | undefined, optOutType?: string | null): SmsKeyword | null {
  const word = normalizeSmsKeyword(body ?? '');
  const twilio = (optOutType ?? '').trim().toUpperCase();
  if (twilio === 'STOP') return { kind: 'stop', keyword: STOPS.has(word) ? word : 'STOP' };
  if (twilio === 'START') return { kind: 'start', keyword: STARTS.has(word) ? word : 'START' };
  if (twilio === 'HELP') return null;
  if (STOPS.has(word)) return { kind: 'stop', keyword: word };
  if (STARTS.has(word)) return { kind: 'start', keyword: word };
  return null;
}

/** A number for a log line: `***` and its last four digits. Never the whole number. */
export function maskSmsPhone(phone: string | null | undefined): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? `***${digits.slice(-4)}` : '***';
}

/**
 * Twilio's message statuses, ranked by how far along a message is. A callback can arrive out of order (`sent`
 * after `delivered`), so a status only ever moves forward; the final ones share the top rank, and the latest of
 * those wins.
 */
export const TWILIO_STATUS_RANK: Readonly<Record<string, number>> = {
  accepted: 1,
  scheduled: 1,
  queued: 2,
  sending: 3,
  sent: 4,
  delivered: 5,
  undelivered: 5,
  failed: 5,
  canceled: 5,
  partially_delivered: 5,
  read: 6,
};

/** The status to keep when `incoming` arrives on a message whose status is `current`. */
export function nextTwilioStatus(current: string | null, incoming: string): string | null {
  const next = TWILIO_STATUS_RANK[incoming];
  if (next === undefined) return current;
  const now = current === null ? undefined : TWILIO_STATUS_RANK[current];
  if (now === undefined) return incoming;
  return next >= now ? incoming : current;
}
