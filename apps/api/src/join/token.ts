// A per-recipient token for a session's short join link.
//
//   token = base64url(user id) "." base64url(first 16 bytes of HMAC-SHA256(key, code + "." + user id))
//
// The key is derived from SESSION_SECRET with its own label, the same split the confirm tokens use,
// so a join token cannot pass as a cookie signature or a confirm token. The URL carries an internal
// user id, not an email, a phone or a name. A bad token is ignored: the tap still redirects.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { sessionJoinCode } from '@ai/core';
import { readSessionSecret } from '../auth/secret';

const LABEL = 'ai-session-join-v1';
const USER_ID = /^[A-Za-z0-9_-]{1,80}$/;

const keyOf = (): Buffer => createHmac('sha256', readSessionSecret()).update(LABEL).digest();

function mac(code: string, userId: string): string {
  return createHmac('sha256', keyOf()).update(`${code}.${userId}`).digest().subarray(0, 16).toString('base64url');
}

/** The token for this learner and session, or null when the id cannot safely sit in a URL. */
export function signJoinToken(sessionId: string, userId: string): string | null {
  if (!USER_ID.test(userId)) return null;
  const body = Buffer.from(userId, 'utf8').toString('base64url');
  return `${body}.${mac(sessionJoinCode(sessionId), userId)}`;
}

/** The user id a token names for this join code, or null when it was not signed here. */
export function verifyJoinToken(code: string, token: string): string | null {
  if (token.length === 0 || token.length > 200) return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || token.indexOf('.', dot + 1) !== -1) return null;
  let userId: string;
  try {
    userId = Buffer.from(token.slice(0, dot), 'base64url').toString('utf8');
  } catch {
    return null;
  }
  if (!USER_ID.test(userId)) return null;
  const given = Buffer.from(token.slice(dot + 1));
  const want = Buffer.from(mac(code, userId));
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
  return userId;
}
