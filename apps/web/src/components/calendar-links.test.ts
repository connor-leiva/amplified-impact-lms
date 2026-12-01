import { describe, expect, it } from 'vitest';
import { sessionCalendarCopy } from '@ai/core';
import { calLinks } from './calendar-links';

const START = Date.parse('2026-12-03T19:00:00Z');

describe('calLinks', () => {
  it('puts the Zoom URL in location and details, and the week page in details, for Google and Outlook', () => {
    const copy = sessionCalendarCopy('https://zoom.us/j/123', 1);
    const links = calLinks({ title: 'Map Your Spend Office Hours', start: START, end: START + 3_600_000, details: copy.details, location: copy.location });
    for (const href of [links.google, links.outlook]) {
      const text = decodeURIComponent(href);
      expect(text).toContain('https://zoom.us/j/123');
      expect(text).toContain('Week page: https://learn.amplifiedimpact.io/learn/week/1');
    }
    expect(links.google).toContain('calendar.google.com/calendar/render');
    expect(links.google).toContain(`location=${encodeURIComponent('https://zoom.us/j/123')}`);
    expect(links.google).toContain('details=');
    expect(links.outlook).toContain('outlook.live.com/calendar/0/deeplink/compose');
    expect(links.outlook).toContain(`location=${encodeURIComponent('https://zoom.us/j/123')}`);
    expect(links.outlook).toContain('body=');
  });

  it('leaves location off when the session has no Zoom URL, and still links the week page', () => {
    const copy = sessionCalendarCopy('', 1);
    const links = calLinks({ title: 'Office Hours', start: START, end: START + 3_600_000, details: copy.details });
    expect(links.google).not.toContain('location=');
    expect(links.outlook).not.toContain('location=');
    expect(decodeURIComponent(links.google)).toContain('Week page: https://learn.amplifiedimpact.io/learn/week/1');
    expect(decodeURIComponent(links.outlook)).toContain('Week page: https://learn.amplifiedimpact.io/learn/week/1');
  });
});
