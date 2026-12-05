// Session timing, shared by the top bar, the Schedule and the locked-week page. Pure functions of a session and "now",
// so the LMS can call them from its view-model or pass the answer in (`next.mode`, `session.state`) and skip them.
//   session  { start (ISO), minutes, joinBefore (minutes the join window opens ahead), replayAt? (ISO) }
// D-225: `handoff/lms-v3/src/components/session.js`, converted to TypeScript and nothing else.

export interface SessionTiming {
  start: string;
  minutes: number;
  joinBefore: number;
  replayAt?: string | null;
}
export type SessionMode = 'wait' | 'join' | 'live';
// D-286: 'unavailable', a live build's replay still missing 48 hours after it ended ("Replay not available yet").
export type SessionState = SessionMode | 'processing' | 'replay' | 'ended' | 'unavailable';

export const sessionEnd = (x: Pick<SessionTiming, 'start' | 'minutes'>): number => Date.parse(x.start) + x.minutes * 60000;
/** The next session's mode: 'wait' (Add to calendar) | 'join' (the join window is open) | 'live'. */
export const sessionMode = (x: Pick<SessionTiming, 'start' | 'joinBefore'>, t: number): SessionMode => (t >= Date.parse(x.start) ? 'live' : Math.floor((Date.parse(x.start) - t) / 60000) < x.joinBefore ? 'join' : 'wait');
/** A session's line on the Schedule: 'wait' | 'join' | 'live' | 'processing' | 'replay' | 'ended'. */
export const sessionState = (x: SessionTiming, t: number): SessionState => (t >= sessionEnd(x) ? (x.replayAt ? (t >= Date.parse(x.replayAt) ? 'replay' : 'processing') : 'ended') : sessionMode(x, t));
/**
 * Minutes -> [[11, 'days'], [21, 'hr']] | [[4, 'days']] | [[3, 'hr'], [0, 'min']] | [[9, 'min']]. The package's units
 * ("hr", as the session lengths say "1 hr 30 min"); D-286: never "0 hr" beside a day count.
 */
export const countdown = (mins: number): [number, string][] => {
  const m = Math.max(0, mins), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  const day: [number, string] = [d, d === 1 ? 'day' : 'days'];
  if (d) return h ? [day, [h, 'hr']] : [day];
  return h ? [[h, 'hr'], [m % 60, 'min']] : [[m, 'min']];
};
/** 1 -> "Add to calendar", 2 -> "Add both to calendar", 3+ -> "Add all to calendar" (the LMS's addLabel) */
export const addLabel = (n: number): string => (n === 1 ? 'Add to calendar' : n === 2 ? 'Add both to calendar' : 'Add all to calendar');
