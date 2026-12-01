// What a learner's calendar invite says about a session: the Zoom join URL, when the session has one,
// and a line to that session's week on learn. The course payload never carries the URL (only the join
// route and this copy do). An empty Zoom URL is left empty. Nothing here invents one.

import { LEARN_ORIGIN } from './skill-guides';

/** The week page a session belongs to, on learn. */
export const sessionWeekUrl = (week: number): string => `${LEARN_ORIGIN}/learn/week/${week}`;

/**
 * Location is the session's Zoom join URL, or empty when the session has none.
 * Details (Google), body (Outlook) and the .ics description are that URL plus the week page.
 */
export function sessionCalendarCopy(
  zoom: string | null | undefined,
  week: number,
): { location: string; details: string } {
  const location = (zoom ?? '').trim();
  const page = `Week page: ${sessionWeekUrl(week)}`;
  return { location, details: location ? `${location}\n${page}` : page };
}
