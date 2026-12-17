import { describe, expect, it } from 'vitest';
import {
  JOIN_OPENS_LEAD_MS,
  currentJoinMode,
  httpsUrl,
  isJoinCode,
  joinClickLine,
  joinLinkDecision,
  joinOpensIn,
  reminderBodyForRecipient,
  seed,
  sessionJoinCode,
  sessionJoinLink,
  sessionJoinPath,
} from '../src';
import { seedProduction } from '../seed/curriculum';

const START = Date.parse('2026-12-16T12:00:00-07:00');
const ZOOM = 'https://zoom.us/j/100';

function session(over: Partial<Parameters<typeof joinLinkDecision>[0]> = {}) {
  return { title: 'Chief Of Staff Live Build', start: START, mins: 90, zoom: ZOOM, live: false, replay: null, ...over };
}

describe('session join codes', () => {
  it('is eight stable characters, and the link is the host plus /j/', () => {
    const code = sessionJoinCode('s_cos');
    expect(code).toMatch(/^[0-9abcdefghjkmnpqrstvwxyz]{8}$/);
    expect(isJoinCode(code)).toBe(true);
    expect(sessionJoinCode('s_cos')).toBe(code);
    expect(sessionJoinCode('s_other')).not.toBe(code);
    expect(sessionJoinPath('s_cos')).toBe(`/j/${code}`);
    expect(sessionJoinLink('s_cos')).toBe(`learn.amplifiedimpact.io/j/${code}`);
    expect(isJoinCode('')).toBe(false);
    expect(isJoinCode('ILOU1234')).toBe(false);
    expect(isJoinCode(`${code}x`)).toBe(false);
  });

  it('gives every seeded session its own code', () => {
    const ids = [...new Set([...seed('live').sessions, ...seedProduction({ owner: { name: 'Connor Leiva', email: 'connor@amplifiedimpact.io' } }).sessions].map((s) => s.id))];
    const codes = ids.map(sessionJoinCode);
    expect(new Set(codes).size).toBe(ids.length);
    expect(codes.every(isJoinCode)).toBe(true);
  });
});

describe('join link decision', () => {
  it('opens Zoom on the same 15 minutes as the sessions page, and waits before that', () => {
    const open = START - JOIN_OPENS_LEAD_MS;
    expect(currentJoinMode(session(), open)).toBe('ready');
    expect(currentJoinMode(session(), open - 1)).toBe('disabled');
    expect(joinLinkDecision(session(), open)).toEqual({ kind: 'zoom', url: ZOOM });
    expect(joinLinkDecision(session(), START + 60_000)).toEqual({ kind: 'zoom', url: ZOOM });
    const early = joinLinkDecision(session(), open - 1);
    expect(early).toEqual({ kind: 'wait', opensAt: open });
  });

  it('follows Go Live before the window, and refuses a Zoom URL that is not https', () => {
    expect(joinLinkDecision(session({ live: true }), START - 86_400_000)).toEqual({ kind: 'zoom', url: ZOOM });
    expect(joinLinkDecision(session({ zoom: '  https://us02web.zoom.us/j/9  ' }), START)).toEqual({ kind: 'zoom', url: 'https://us02web.zoom.us/j/9' });
    expect(joinLinkDecision(session({ zoom: '' }), START).kind).toBe('sessions');
    expect(joinLinkDecision(session({ zoom: 'http://zoom.us/j/1' }), START).kind).toBe('sessions');
    expect(joinLinkDecision(session({ zoom: 'javascript:alert(1)' }), START).kind).toBe('sessions');
    expect(joinLinkDecision(session({ zoom: '' }), START - 86_400_000).kind).toBe('sessions');
    expect(httpsUrl('https://zoom.us/j/1')).toBe('https://zoom.us/j/1');
    expect(httpsUrl('http://zoom.us/j/1')).toBeNull();
  });

  it('sends an ended session to its replay, or to the sessions page', () => {
    const after = START + 90 * 60_000;
    expect(joinLinkDecision(session(), after).kind).toBe('sessions');
    expect(joinLinkDecision(session({ replay: 'processing' }), after).kind).toBe('sessions');
    expect(joinLinkDecision(session({ replay: 'ready', replayUrl: 'https://zoom.us/rec/share/abc' }), after)).toEqual({
      kind: 'replay',
      url: 'https://zoom.us/rec/share/abc',
    });
    expect(joinLinkDecision(session({ replay: 'ready', replayUrl: '/api/files/course/uploads/2026/12/a.mp4' }), after)).toEqual({
      kind: 'replay',
      url: '/api/files/course/uploads/2026/12/a.mp4',
    });
    expect(joinLinkDecision(session({ replay: 'ready', replayUrl: 'http://evil.example/r' }), after).kind).toBe('sessions');
    // End Session before the start: the replay state wins, and Join does not open.
    expect(joinLinkDecision(session({ replay: 'processing' }), START - 60_000).kind).toBe('sessions');
  });
});

describe('reminder personal links and click counts', () => {
  it('adds one token and does not add a second', () => {
    const body = `Join here: ${sessionJoinLink('s_cos')} today`;
    const once = reminderBodyForRecipient(body, 's_cos', 'abc.def');
    expect(once).toBe(`Join here: ${sessionJoinLink('s_cos')}?t=abc.def today`);
    expect(reminderBodyForRecipient(once, 's_cos', 'zzz.yyy')).toBe(once);
    expect(reminderBodyForRecipient('No link here', 's_cos', 'abc.def')).toBe('No link here');
    expect(reminderBodyForRecipient(body, 's_cos', 'not a token')).toBe(body);
    expect(reminderBodyForRecipient(body, 's_other', 'abc.def')).toBe(body);
  });

  it('words the countdown and the click line', () => {
    expect(joinOpensIn(0)).toBe('0 seconds');
    expect(joinOpensIn(1000)).toBe('1 second');
    expect(joinOpensIn(2 * 60_000 + 500)).toBe('2 minutes 1 second');
    expect(joinOpensIn(2 * 3_600_000 + 14 * 60_000)).toBe('2 hours 14 minutes');
    expect(joinOpensIn(86_400_000 + 3_600_000)).toBe('1 day 1 hour');
    expect(joinClickLine(0, 0)).toBe('0 total, 0 learners');
    expect(joinClickLine(1, 1)).toBe('1 total, 1 learner');
    expect(joinClickLine(12, 9)).toBe('12 total, 9 learners');
  });
});
