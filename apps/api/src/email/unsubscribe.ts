// CAN-SPAM for non-transactional email (D-279).
//
// WHICH EMAILS. Only `announcement` (staff's announcements to learners) and `weekly-digest` (the owners' Monday
// digest) are non-transactional. Every other template is an account email (sign-in, passwords, invites), a receipt or
// purchase email, or a message about a course the reader paid for (session reminders, replays, Week 0, the welcome),
// and stays exactly as it was: no footer, no header, never suppressed.
//
// WHAT A NON-TRANSACTIONAL EMAIL CARRIES (`transport.ts` adds all three):
//   - a footer with an unsubscribe link and the postal address (`EmailLayout`'s `footer`);
//   - `List-Unsubscribe: <url>` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058), so a mail client's
//     own Unsubscribe button works without opening anything;
//   - a check before the send: an address in `email_opt_outs` gets nothing (`opt-outs.ts`, registered at startup).
//
// THE LINK. `${APP_URL}/api/email/unsubscribe?t=<token>`. The token is the address and an HMAC of it under the session
// secret, so it needs no table, never expires, and cannot be made for an address by anyone without the secret.
// Rotating SESSION_SECRET makes older links show "this link isn't valid" with the support address; the mail client's
// one-click header in a newer email still works.
//
// THE ADDRESS. `EMAIL_POSTAL_ADDRESS`, or, unset, the address the Privacy Policy and Terms publish.
//
// This file is pure (no database), so `transport.ts` can import it and stay a leaf.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { readSessionSecret } from '../auth/secret';
import type { TemplateName } from './subjects';
import { appBase } from './templates/links';

/** The non-transactional templates. Everything else is transactional and untouched. */
export const NON_TRANSACTIONAL_TEMPLATES = ['announcement', 'weekly-digest'] as const satisfies readonly TemplateName[];

export const isNonTransactional = (template: TemplateName): boolean => (NON_TRANSACTIONAL_TEMPLATES as readonly string[]).includes(template);

/** The route the link and the header point at. */
export const UNSUBSCRIBE_PATH = '/api/email/unsubscribe';

/** The postal address the Privacy Policy and Terms publish (`apps/web/src/legal/content.ts`). */
export const DEFAULT_POSTAL_ADDRESS = 'Amplified Impact, LLC, 1173 N Shepard Crk Pkwy Ste A, Farmington, UT 84025';

/** The footer's postal address: `EMAIL_POSTAL_ADDRESS`, or the published one. */
export function postalAddress(env: NodeJS.ProcessEnv = process.env): string {
  const v = env.EMAIL_POSTAL_ADDRESS?.trim();
  return v ? v : DEFAULT_POSTAL_ADDRESS;
}

/** An address as `users.email` keeps it. */
export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

const b64url = (b: Buffer): string => b.toString('base64url');

function signature(email: string, secret: string): string {
  return b64url(createHmac('sha256', secret).update(`email-unsubscribe:v1:${email}`).digest()).slice(0, 32);
}

/** The token for one address: the address, then its signature. */
export function unsubscribeToken(email: string, secret: string = readSessionSecret()): string {
  const e = normalizeEmail(email);
  return `${b64url(Buffer.from(e, 'utf8'))}.${signature(e, secret)}`;
}

/** The address a token was made for, or null for anything that is not one of ours. */
export function verifyUnsubscribeToken(token: unknown, secret: string = readSessionSecret()): string | null {
  if (typeof token !== 'string' || token.length > 600) return null;
  const m = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{32})$/.exec(token);
  if (!m) return null;
  const email = Buffer.from(m[1]!, 'base64url').toString('utf8');
  if (!email.includes('@') || email !== normalizeEmail(email)) return null;
  const want = Buffer.from(signature(email, secret));
  const got = Buffer.from(m[2]!);
  return want.length === got.length && timingSafeEqual(want, got) ? email : null;
}

/** The absolute unsubscribe URL for one address. Throws, as `absolute()` does, when APP_URL is unusable. */
export function unsubscribeUrl(email: string, appUrl?: string | null, secret?: string): string {
  return `${appBase(appUrl)}${UNSUBSCRIBE_PATH}?t=${encodeURIComponent(unsubscribeToken(email, secret))}`;
}

/** RFC 2369 and RFC 8058: the two headers a non-transactional email carries. */
export function listUnsubscribeHeaders(url: string): Record<string, string> {
  return { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
}
