import { describe, expect, it } from 'vitest';
import { ics, sessionCalendarCopy } from '../src/index';

describe('sessionCalendarCopy', () => {
  it('puts the Zoom URL in location and details, with the week page, and invents nothing when the URL is empty', () => {
    expect(sessionCalendarCopy(' https://zoom.us/j/123 ', 1)).toEqual({
      location: 'https://zoom.us/j/123',
      details: 'https://zoom.us/j/123\nWeek page: https://learn.amplifiedimpact.io/learn/week/1',
    });
    expect(sessionCalendarCopy('', 3)).toEqual({
      location: '',
      details: 'Week page: https://learn.amplifiedimpact.io/learn/week/3',
    });
    expect(sessionCalendarCopy(undefined, 3).location).toBe('');
  });

  it('writes LOCATION, URL and DESCRIPTION on a learner .ics, and leaves URL off when there is no join URL', () => {
    const copy = sessionCalendarCopy('https://zoom.us/j/123', 1);
    const file = ics([
      { id: 's', title: 'Office Hours', start: 0, end: 60_000, url: copy.location, link: copy.location, desc: copy.details.replace(/\n/g, '\\n') },
    ]);
    expect(file).toContain('LOCATION:https://zoom.us/j/123');
    expect(file).toContain('URL:https://zoom.us/j/123');
    expect(file).toContain('DESCRIPTION:https://zoom.us/j/123\\nWeek page: https://learn.amplifiedimpact.io/learn/week/1');
    const empty = ics([{ id: 's', title: 'Office Hours', start: 0, end: 60_000, desc: sessionCalendarCopy('', 2).details }]);
    expect(empty).not.toContain('URL:');
    expect(empty).toContain('LOCATION:');
    expect(empty).toContain('Week page: https://learn.amplifiedimpact.io/learn/week/2');
  });
});
