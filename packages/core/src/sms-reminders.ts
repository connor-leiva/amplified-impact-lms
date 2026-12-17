// A session reminder text (staff schedule it; the API sends it through the same door as the opt-in
// confirmation). Pure: no clock, no fetch, no database.
//
// TWO PRESETS, both editable before they are scheduled. The morning text is three hours before the
// session and names the session and its start, Mountain Time first and Central Time after it. The
// other is fifteen minutes before and signs off with the staff member's first name. Both use that
// session's short join link, not the sessions page. The words below are the ones for Wednesday,
// Dec 16, 2026, "Chief Of Staff Live Build" at 12:00 PM MT / 1:00 PM CT, signed Connor, when those
// are the inputs. Staff can change the message. Every recipient gets that same link. Signing in is
// what ties a tap to a learner.
//
// Times learners read are `sessionTimeMtCtParts`: the start clock only, not the session's length.

import { zonedInputs, zonedInstant } from './course-actions';
import { sessionJoinLink } from './join-link';
import { dueTimeMtCt, sessionTimeMtCtParts } from './release';

/** `sms_messages.kind` for one of these texts. */
export const SMS_REMINDER_KIND = 'session_reminder';

/** Who may schedule or cancel one. Instructor, Content Editor and Support may not. */
export const SMS_REMINDER_ROLES = ['Owner', 'Admin'] as const;

/** How long a message may be. Twilio accepts more; this keeps a text short enough to read. */
export const SMS_REMINDER_BODY_MAX = 1000;

/** Central Time, the zone the schedule form types a send time in. */
export const SMS_REMINDER_CENTRAL = 'America/Chicago';

/** The morning text goes out this long before the session starts. */
export const SMS_REMINDER_MORNING_LEAD_MS = 3 * 60 * 60 * 1000;

/** The short text goes out this long before the session starts. */
export const SMS_REMINDER_FIFTEEN_LEAD_MS = 15 * 60 * 1000;

const EM_DASH = /—|–/;

export type ReminderStatus = 'scheduled' | 'cancelled' | 'queued';

export function canScheduleSmsReminder(role: string | null | undefined): boolean {
  return role === 'Owner' || role === 'Admin';
}

/** The first word of a staff member's name, for the sign-off. */
export function reminderSignOff(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}

/** "12:00 PM MT / 1:00 PM CT", the start only, with ordinary spaces. */
export function reminderStartClocks(start: number): string {
  return sessionTimeMtCtParts(start).time.replace(/\u202f/g, ' ').replace(/\u00a0/g, ' ');
}

/** Three hours before `start`. */
export const morningSendAt = (start: number): number => start - SMS_REMINDER_MORNING_LEAD_MS;

/** Fifteen minutes before `start`. */
export const fifteenSendAt = (start: number): number => start - SMS_REMINDER_FIFTEEN_LEAD_MS;

/**
 * The morning text. For "Chief Of Staff Live Build" starting at 12:00 PM MT on Dec 16, 2026, this is
 * the 10:00 AM CT message, with that session's short join link in place of the sessions page.
 */
export function morningReminderBody(title: string, start: number, sessionId: string): string {
  return `Amplified Impact: We build together today! ${title.trim()} starts at ${reminderStartClocks(start)}. Join here: ${sessionJoinLink(sessionId)} Reply STOP to opt out`;
}

/**
 * The fifteen-minute text. With the sign-off "Connor", this is the 12:45 PM CT message, and the
 * link is that session's short join link.
 */
export function fifteenReminderBody(signOff: string, sessionId: string): string {
  return `Amplified Impact: We start in 15 minutes and Join is open now. ${sessionJoinLink(sessionId)} See you there, ${signOff.trim()}.`;
}

/** A send time typed as a Central date (`2026-12-16`) and time (`10:00`). NaN when it is not a real minute. */
export function reminderSendAt(date: string, time: string): number {
  return zonedInstant(date, time, SMS_REMINDER_CENTRAL);
}

/** An instant as the Central date and time inputs. */
export function reminderCentralInputs(t: number): { date: string; time: string } {
  return zonedInputs(t, SMS_REMINDER_CENTRAL);
}

/** A send time as staff and learners read it: Mountain first, Central after. */
export function reminderWhen(t: number): string {
  return dueTimeMtCt(t).replace(/\u202f/g, ' ').replace(/\u00a0/g, ' ');
}

const BODY_ERRORS = {
  empty: 'Write the message first.',
  long: `That message is too long. Keep it under ${SMS_REMINDER_BODY_MAX} characters.`,
  dash: 'Use a comma, a colon or a period instead of a dash.',
} as const;

/** What is wrong with a message, or null when it can be scheduled. The stored text is trimmed. */
export function reminderBodyError(body: string): string | null {
  const text = body.trim();
  if (text.length === 0) return BODY_ERRORS.empty;
  if (text.length > SMS_REMINDER_BODY_MAX) return BODY_ERRORS.long;
  if (EM_DASH.test(text)) return BODY_ERRORS.dash;
  return null;
}

/**
 * What is wrong with a schedule, or null. A send time up to a minute behind `now` is kept, so a slow
 * click still schedules. Anything earlier is refused, so a past text is not sent on the next pass.
 */
export function reminderScheduleError(input: { sessionId: string; body: string; sendAt: number }, now: number): string | null {
  if (input.sessionId.trim() === '') return 'Pick a session.';
  const body = reminderBodyError(input.body);
  if (body) return body;
  if (!Number.isFinite(input.sendAt)) return 'Pick a date and time.';
  if (input.sendAt < now - 60_000) return 'That time has passed. Pick a later time.';
  return null;
}

export interface ReminderCounts {
  waiting: number;
  sent: number;
  skipped: number;
  notSent: number;
}

/** How a queued text reports what happened, in plain language. */
export function reminderCountLine(counts: ReminderCounts): string {
  const parts: string[] = [];
  if (counts.sent) parts.push(`${counts.sent} sent`);
  if (counts.skipped) parts.push(`${counts.skipped} skipped`);
  if (counts.notSent) parts.push(`${counts.notSent} not sent`);
  if (counts.waiting) parts.push(`${counts.waiting} waiting`);
  if (parts.length === 0) return 'No learners were opted in.';
  return `${parts.join(', ')}.`;
}
