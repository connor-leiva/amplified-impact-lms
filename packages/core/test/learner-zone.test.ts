import { afterEach, describe, expect, it } from 'vitest';
import { monthYear, partOfDay, dayYear } from '../src/learner';
import { civilDate } from '../src/schedule';
import { setTimeStyle, setViewerZone } from '../src/time';

// D-286: every learner-facing day (a calendar cell, a month label, the greeting) reads the zone `fmt.*` prints dates in.
describe('learner-facing days read Mountain Time with LMS v3 on (D-286)', () => {
  afterEach(() => {
    setTimeStyle('viewer');
    setViewerZone(null);
  });

  it('a calendar cell, the month and the greeting turn at Mountain midnight and noon, not the viewer’s', () => {
    // 12:30 AM CT on Dec 1 is still Nov 30 in Mountain Time.
    const t = Date.parse('2026-12-01T00:30:00-06:00');
    setViewerZone('America/Chicago');
    expect(civilDate(t)).toEqual({ y: 2026, m: 11, d: 1 });
    expect(monthYear(t)).toBe('December 2026');
    setTimeStyle('mtct');
    expect(civilDate(t)).toEqual({ y: 2026, m: 10, d: 30 });
    expect(monthYear(t)).toBe('November 2026');
    expect(dayYear(t)).toBe('Mon, Nov 30, 2026');
    // 12:30 PM CT is 11:30 AM MT: morning in the portal, afternoon on a Central viewer's clock.
    const noon = Date.parse('2026-12-04T12:30:00-06:00');
    expect(partOfDay(noon)).toBe('morning');
    setTimeStyle('viewer');
    expect(partOfDay(noon)).toBe('afternoon');
  });

  it('follows daylight saving: Mountain midnight is 06:00 UTC in summer and 07:00 UTC in winter', () => {
    setTimeStyle('mtct');
    expect(civilDate(Date.parse('2027-07-01T05:59:00Z')).d).toBe(30);
    expect(civilDate(Date.parse('2027-07-01T06:00:00Z')).d).toBe(1);
    expect(civilDate(Date.parse('2026-12-02T06:59:00Z')).d).toBe(1);
    expect(civilDate(Date.parse('2026-12-02T07:00:00Z')).d).toBe(2);
  });
});
