// A short join link for one live session (`learn.amplifiedimpact.io/j/<code>`).
//
// The code is a pure function of the session id, so it can be printed hours before the session and
// does not move when the title, the time or the Zoom URL changes. It is not a secret: anyone who
// has it can open the meeting while Join is open. A per-recipient token (`?t=`) is how a text names
// its learner without putting an email, a phone or a name in the URL. The API signs that token.
//
// The same 15 minutes as `currentJoinMode`. Before that, the link is a holding page. Once the
// session has ended (including End Session), it goes to the replay when one is published, and to
// the sessions page otherwise. A session with no https Zoom URL goes to the sessions page too.

import { currentJoinMode, currentSessionState } from './sessions';
import type { Session } from './types';

/** The host the texts print, with no scheme, matching the old sessions line. */
export const JOIN_LINK_HOST = 'learn.amplifiedimpact.io';

/** How many characters `sessionJoinCode` returns. Short enough for a text. */
export const JOIN_CODE_LENGTH = 8;

/** Crockford base32, lower case, with the ambiguous letters left out. */
export const JOIN_CODE_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

/** Join opens this long before the start. The same window as `joinMode` and `currentJoinMode`. */
export const JOIN_OPENS_LEAD_MS = 15 * 60 * 1000;

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const FNV_MASK = 0xffffffffffffffffn;

/** FNV-1a over the UTF-16 code units. Session ids are ASCII, so this is the bytes. */
function fnv1a64(text: string): bigint {
  let hash = FNV_OFFSET;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * FNV_PRIME) & FNV_MASK;
  }
  return hash;
}

/**
 * Eight characters, stable for the life of the session id. The same id always yields the same code,
 * in the browser and in the API, with no table to keep in step.
 */
export function sessionJoinCode(sessionId: string): string {
  let hash = fnv1a64(`ai-join-v1:${sessionId}`);
  let out = '';
  for (let i = 0; i < JOIN_CODE_LENGTH; i++) {
    out += JOIN_CODE_ALPHABET[Number(hash & 31n)];
    hash >>= 5n;
  }
  return out;
}

export function isJoinCode(code: string): boolean {
  if (code.length !== JOIN_CODE_LENGTH) return false;
  for (const ch of code) if (!JOIN_CODE_ALPHABET.includes(ch)) return false;
  return true;
}

/** `/j/<code>`, the path on this site. */
export function sessionJoinPath(sessionId: string): string {
  return `/j/${sessionJoinCode(sessionId)}`;
}

/** `learn.amplifiedimpact.io/j/<code>`, the line a text shows. No scheme, so it stays short. */
export function sessionJoinLink(sessionId: string): string {
  return `${JOIN_LINK_HOST}${sessionJoinPath(sessionId)}`;
}

/**
 * The scheduled text, with this recipient's token on the session's join link. A message that does
 * not contain the link is sent unchanged. A link that already carries `?t=` is left as it is, so
 * running this twice does not stack tokens.
 */
export function reminderBodyForRecipient(body: string, sessionId: string, token: string): string {
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return body;
  const shared = sessionJoinLink(sessionId);
  if (!body.includes(shared)) return body;
  const personal = `${shared}?t=${token}`;
  const parts = body.split(shared);
  let out = parts[0] ?? '';
  for (let i = 1; i < parts.length; i++) {
    const rest = parts[i] ?? '';
    out += (rest.startsWith('?t=') ? shared : personal) + rest;
  }
  return out;
}

/** What a tap should do. `url` is https, or a same-origin path for a replay file. */
export type JoinLinkDecision =
  | { kind: 'zoom'; url: string }
  | { kind: 'replay'; url: string }
  | { kind: 'sessions' }
  | { kind: 'wait'; opensAt: number };

export type JoinLinkSession = Pick<Session, 'title' | 'start' | 'mins' | 'zoom'> &
  Partial<Pick<Session, 'live' | 'replay' | 'replayUrl'>>;

/** An https URL, or null. `http`, `javascript` and anything that does not parse are refused. */
export function httpsUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  try {
    if (new URL(trimmed).protocol !== 'https:') return null;
  } catch {
    return null;
  }
  return trimmed;
}

/** A published replay: an https URL, or a same-origin path. */
function replayTarget(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  return httpsUrl(trimmed);
}

/**
 * Where `/j/<code>` sends this session at `now`.
 *
 * Ended (the clock, or End Session) comes first, then the open Join window, then a wait. No https
 * Zoom URL skips the wait: there is nothing for the page to open.
 */
export function joinLinkDecision(session: JoinLinkSession, now: number): JoinLinkDecision {
  const state = currentSessionState(session, now);
  if (state === 'replay' || state === 'processing') {
    if (session.replay === 'ready') {
      const url = replayTarget(session.replayUrl);
      if (url) return { kind: 'replay', url };
    }
    return { kind: 'sessions' };
  }
  const zoom = httpsUrl(session.zoom);
  const mode = currentJoinMode(session, now);
  if (mode === 'ready' || mode === 'live') return zoom ? { kind: 'zoom', url: zoom } : { kind: 'sessions' };
  if (!zoom) return { kind: 'sessions' };
  return { kind: 'wait', opensAt: session.start - JOIN_OPENS_LEAD_MS };
}

function unit(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "2 hours 14 minutes", the time until Join opens. Zero is "0 seconds". */
export function joinOpensIn(ms: number): string {
  let s = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  if (d === 0 && h === 0 && m === 0) return unit(s, 'second', 'seconds');
  const parts: string[] = [];
  if (d) parts.push(unit(d, 'day', 'days'));
  if (h) parts.push(unit(h, 'hour', 'hours'));
  if (m) parts.push(unit(m, 'minute', 'minutes'));
  if (d === 0 && h === 0) parts.push(unit(s, 'second', 'seconds'));
  return parts.join(' ');
}

/** "12 total, 9 learners". The count an Owner or an Admin reads under a session's link. */
export function joinClickLine(total: number, learners: number): string {
  const clicks = total === 1 ? '1 total' : `${total} total`;
  const people = learners === 1 ? '1 learner' : `${learners} learners`;
  return `${clicks}, ${people}`;
}
