// D-274: a typed MT time may be followed by the Central time `sessionTimeMtCtParts` prints, and the learner
// portal (LMS v3 on) appends that Central time when the pair is missing.
import { afterEach, describe, expect, it } from 'vitest';
import { rulesBroken } from '../src/course-rules';
import type { CopyField } from '../src/course-rules';
import { sessionTimeMtCtParts } from '../src/release';
import { setTimeStyle } from '../src/time';
import { withCentralTime } from '../src/typed-time';

const f = (text: string): CopyField => ({ path: 'x', label: 'X', text });

const DETAIL = 'Wed, Dec 2, 2026, 12:00 to 1:30 PM MT. Every live build is on Wednesday.';
const PAIR = '12:00 to 1:30 PM MT / 1:00 to 2:30 PM CT';
const CLOCK = '12:00 PM MT / 1:00 PM CT';

afterEach(() => setTimeStyle('viewer'));

describe('typed times (D-274)', () => {
  it('accepts MT alone, and MT followed by the matching CT', () => {
    for (const t of [
      'Builds start at 12:00 PM MT.',
      'Office hours, 12:00 to 1:00 PM MT.',
      'Office hours, 12:00 PM to 1:00 PM MT.',
      'Office hours, 12:00 PM – 1:00 PM MT.',
      `Live builds run ${PAIR}.`,
      `The build is ${CLOCK}.`,
      '12:00 PM to 1:30 PM MT / 1:00 PM to 2:30 PM CT',
      DETAIL,
      `${DETAIL.replace(' MT.', ' MT / 1:00 to 2:30 PM CT.')}`,
      'Sun, Nov 1, 2026, 1:30 AM MT / 1:30 AM CT',
    ]) {
      expect(rulesBroken(f(t)), t).toEqual([]);
    }
  });

  it('still refuses a CT-only time, a bare time, and a CT that does not match its MT', () => {
    for (const t of [
      'Wednesdays at 1:00 PM CT.',
      'Starts at 12 pm.',
      'At 9:30 a.m. MST.',
      'From 12:00 PM to 1:00 PM.',
      '12:00 PM MT / 2:00 PM CT',
      '12:00 to 1:30 PM MT / 1:00 to 3:00 PM CT',
      '12:00 PM MT / 1:00 PM CT and then 4:00 PM CT',
    ]) {
      expect(rulesBroken(f(t)), t).toEqual(['time_zone']);
    }
  });

  it('appends the formatter’s Central time when v3 is on, and does not append twice', () => {
    setTimeStyle('mtct');
    const build = Date.parse('2026-12-02T12:00:00-07:00');
    expect(sessionTimeMtCtParts(build, 90).time).toBe(PAIR);
    expect(withCentralTime(DETAIL)).toBe('Wed, Dec 2, 2026, 12:00 to 1:30 PM MT / 1:00 to 2:30 PM CT. Every live build is on Wednesday.');
    expect(withCentralTime('Live builds run 12:00 PM MT.')).toBe(`Live builds run ${CLOCK}.`);
    expect(withCentralTime(`Live builds run ${PAIR}.`)).toBe(`Live builds run ${PAIR}.`);
    expect(withCentralTime(`The build is ${CLOCK}.`)).toBe(`The build is ${CLOCK}.`);
    expect(withCentralTime('Wed builds and Thu office hours · 1:00 PM CT')).toBe('Wed builds and Thu office hours · 1:00 PM CT');
    expect(withCentralTime('No clock here.')).toBe('No clock here.');
    // The morning the clocks fall back, Central matches Mountain. The date in the line is what the helper reads.
    expect(withCentralTime('Sun, Nov 1, 2026, 1:30 AM MT.')).toBe('Sun, Nov 1, 2026, 1:30 AM MT / 1:30 AM CT.');
  });

  it('leaves typed copy unchanged when v3 is off', () => {
    expect(withCentralTime(DETAIL)).toBe(DETAIL);
    expect(withCentralTime(`Live builds run ${PAIR}.`)).toBe(`Live builds run ${PAIR}.`);
  });
});
