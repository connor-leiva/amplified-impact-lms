import { describe, expect, it } from 'vitest';
import {
  canScheduleSmsReminder,
  fifteenReminderBody,
  fifteenSendAt,
  morningReminderBody,
  morningSendAt,
  reminderBodyError,
  reminderCountLine,
  reminderScheduleError,
  reminderSignOff,
  reminderWhen,
  sessionJoinLink,
} from '../src';

// Wednesday, Dec 16, 2026, 12:00 PM MT, which is 1:00 PM CT.
const START = Date.parse('2026-12-16T12:00:00-07:00');
const SESSION = 's_cos';
const LINK = sessionJoinLink(SESSION);
const MORNING = `Amplified Impact: We build together today! Chief Of Staff Live Build starts at 12:00 PM MT / 1:00 PM CT. Join here: ${LINK} Reply STOP to opt out`;
const FIFTEEN = `Amplified Impact: We start in 15 minutes and Join is open now. ${LINK} See you there, Connor.`;

describe('session reminder texts', () => {
  it('builds the two Dec 16 texts, and the times they go out', () => {
    expect(morningReminderBody('Chief Of Staff Live Build', START, SESSION)).toBe(MORNING);
    expect(fifteenReminderBody('Connor', SESSION)).toBe(FIFTEEN);
    expect(MORNING).not.toContain('/sessions');
    expect(FIFTEEN).not.toContain('/sessions');
    expect(MORNING).toContain(LINK);
    expect(morningSendAt(START)).toBe(Date.parse('2026-12-16T10:00:00-06:00'));
    expect(fifteenSendAt(START)).toBe(Date.parse('2026-12-16T12:45:00-06:00'));
    expect(reminderWhen(morningSendAt(START))).toBe('Wed, Dec 16 at 9:00 AM MT / 10:00 AM CT');
    expect(reminderWhen(fifteenSendAt(START))).toBe('Wed, Dec 16 at 11:45 AM MT / 12:45 PM CT');
    expect(reminderWhen(START)).toBe('Wed, Dec 16 at 12:00 PM MT / 1:00 PM CT');
  });

  it('signs off with the first name, and only an Owner or an Admin may schedule', () => {
    expect(reminderSignOff('Connor Leiva')).toBe('Connor');
    expect(reminderSignOff('  Casey Lin ')).toBe('Casey');
    expect(fifteenReminderBody(reminderSignOff('Connor Leiva'), SESSION)).toBe(FIFTEEN);
    for (const role of ['Owner', 'Admin']) expect(canScheduleSmsReminder(role)).toBe(true);
    for (const role of ['Instructor', 'Content Editor', 'Support', null, undefined, '']) expect(canScheduleSmsReminder(role)).toBe(false);
  });

  it('refuses an empty message, a dash, a message that is too long, and a time that has passed', () => {
    expect(reminderBodyError('  hello  ')).toBeNull();
    expect(reminderBodyError('   ')).toBe('Write the message first.');
    expect(reminderBodyError('See you there — Connor')).toMatch(/dash/);
    expect(reminderBodyError('See you there – Connor')).toMatch(/dash/);
    expect(reminderBodyError('a'.repeat(1001))).toMatch(/too long/);
    const now = Date.parse('2026-12-16T15:00:00Z');
    expect(reminderScheduleError({ sessionId: 's1', body: MORNING, sendAt: morningSendAt(START) }, now)).toBeNull();
    expect(reminderScheduleError({ sessionId: '', body: MORNING, sendAt: morningSendAt(START) }, now)).toBe('Pick a session.');
    expect(reminderScheduleError({ sessionId: 's1', body: MORNING, sendAt: now - 120_000 }, now)).toBe('That time has passed. Pick a later time.');
    expect(reminderScheduleError({ sessionId: 's1', body: MORNING, sendAt: now - 30_000 }, now)).toBeNull();
  });

  it('says what a queued text did', () => {
    expect(reminderCountLine({ waiting: 0, sent: 0, skipped: 0, notSent: 0 })).toBe('No learners were opted in.');
    expect(reminderCountLine({ waiting: 0, sent: 4, skipped: 1, notSent: 2 })).toBe('4 sent, 1 skipped, 2 not sent.');
    expect(reminderCountLine({ waiting: 3, sent: 0, skipped: 0, notSent: 0 })).toBe('3 waiting.');
  });
});
