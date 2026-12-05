import { describe, expect, it } from 'vitest';
import { currentJoinMode, currentSessionState, joinMode, sessionState } from '../src/sessions';

// D-286: End Session no longer moves a session's start; a session that isn't live with a replay state reads as over.
const MIN = 60_000;
const START = Date.parse('2026-12-09T12:00:00-07:00');
const build = { start: START, mins: 90 };

describe('currentSessionState and currentJoinMode (D-286)', () => {
  it('by its times alone, exactly the reference rule', () => {
    for (const off of [-24 * 60, -16, -15, -1, 0, 1, 45, 89, 90, 600]) {
      const t = START + off * MIN;
      expect(currentSessionState(build, t), `${off}`).toBe(sessionState(build, t));
      expect(currentJoinMode(build, t), `${off}`).toBe(joinMode(build, t));
    }
    expect(currentSessionState(null, START)).toBe('none');
    expect(currentJoinMode(null, START)).toBe('disabled');
  });

  it('Go Live early: live and joinable before the start', () => {
    const live = { ...build, live: true };
    expect(currentSessionState(live, START - 60 * MIN)).toBe('live');
    expect(currentJoinMode(live, START - 60 * MIN)).toBe('live');
  });

  it('End Session 30 minutes in: over at once (Replay processing, no Join), the start unchanged', () => {
    const ended = { ...build, live: false, replay: 'processing' as const };
    const t = START + 30 * MIN;
    expect(sessionState(ended, t)).toBe('live'); // the reference reads only the times
    expect(currentSessionState(ended, t)).toBe('processing');
    expect(currentJoinMode(ended, t)).toBe('disabled');
  });

  it('Go Live early, then End Session before the start: over, and the join window never reopens', () => {
    const ended = { ...build, live: false, replay: 'processing' as const };
    expect(currentSessionState(ended, START - 10 * MIN)).toBe('processing');
    expect(currentJoinMode(ended, START - 10 * MIN)).toBe('disabled');
  });

  it('a replay published before the scheduled end reads Replay', () => {
    expect(currentSessionState({ ...build, replay: 'ready' as const }, START + 60 * MIN)).toBe('replay');
  });
});
