// Twilio (D-290): the Messaging API call that sends a text, and the signature on every webhook Twilio sends us.
//
// SENDING. `POST /2010-04-01/Accounts/{AccountSid}/Messages.json` with `To`, `Body` and `MessagingServiceSid`, never
// a `From`: the Messaging Service picks the sender from its own pool, so the campaign's registered numbers are the
// only ones that can send. Basic auth with the Account SID and the Auth Token. Every value comes from the
// environment (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID`); all three or nothing.
//
// THE GATE. `SMS_ENABLED=true`, exactly (any case), lets a text reach Twilio. Unset, or anything else, and nothing is
// ever sent: the caller logs what it would have sent and makes no call. Off by default, so a deploy before Connor
// sets the variables, or while the A2P campaign is still in review, can never text anyone.
//
// THE SIGNATURE. Twilio signs each webhook with `X-Twilio-Signature`: base64 HMAC-SHA1, keyed by the Auth Token, over
// the full URL it called followed by every POST parameter, sorted by name, as name and value run together
// (repeated names: each distinct value, sorted). Twilio's own libraries accept the URL with or without its default
// port, and so does this. Compared in constant time.
//
// PRIVACY. Nothing this file returns, throws or logs carries the Auth Token, a number or a response body (which can
// echo the number back). A failure is a kind, a status and Twilio's numeric error code.

import { createHmac, timingSafeEqual } from 'node:crypto';

/** Twilio's REST host. */
export const TWILIO_API_BASE = 'https://api.twilio.com';
export const TWILIO_TIMEOUT_MS = 10_000;

export type Fetch = typeof fetch;

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  messagingServiceSid: string;
}

type Env = NodeJS.ProcessEnv;

/** All three variables, trimmed, or null: a half-configured sender sends nothing. */
export function readTwilioConfig(env: Env = process.env): TwilioConfig | null {
  const accountSid = (env.TWILIO_ACCOUNT_SID ?? '').trim();
  const authToken = (env.TWILIO_AUTH_TOKEN ?? '').trim();
  const messagingServiceSid = (env.TWILIO_MESSAGING_SERVICE_SID ?? '').trim();
  if (accountSid === '' || authToken === '' || messagingServiceSid === '') return null;
  return { accountSid, authToken, messagingServiceSid };
}

/** The Auth Token alone, which is all the webhooks need to check a signature, or null when it is not set. */
export function readTwilioAuthToken(env: Env = process.env): string | null {
  const token = (env.TWILIO_AUTH_TOKEN ?? '').trim();
  return token === '' ? null : token;
}

/** The send gate: `SMS_ENABLED=true` and nothing else turns sending on. Off by default. */
export const smsEnabled = (env: Env = process.env): boolean => (env.SMS_ENABLED ?? '').trim().toLowerCase() === 'true';

// --- sending ---------------------------------------------------------------------------------------

export type TwilioFailureKind =
  | 'unauthorized' // 401/403: the SID or token is wrong, or the account is suspended
  | 'rejected' // another 4xx: Twilio refused this message (an opted-out or invalid number, …), with its code
  | 'rate-limited' // 429
  | 'server' // 5xx
  | 'timeout' // no answer in time: it may or may not have been sent
  | 'network'
  | 'malformed'; // a 2xx we could not read a message SID out of

export type TwilioSendResult =
  | { ok: true; sid: string; status: string | null }
  | { ok: false; kind: TwilioFailureKind; status?: number; code?: string };

export interface TwilioSendOptions {
  config: TwilioConfig;
  fetch?: Fetch;
  timeoutMs?: number;
}

function kindForStatus(status: number): TwilioFailureKind {
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 429) return 'rate-limited';
  if (status >= 500) return 'server';
  return 'rejected';
}

const asRecord = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** The address a message is created at. */
export const messagesUrl = (accountSid: string): string => `${TWILIO_API_BASE}/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;

/** Send one text through the Messaging Service. The caller has already checked the gate and the opt-outs. */
export async function sendTwilioMessage(message: { to: string; body: string }, options: TwilioSendOptions): Promise<TwilioSendResult> {
  const { config } = options;
  const doFetch = options.fetch ?? fetch;
  const form = new URLSearchParams({ To: message.to, MessagingServiceSid: config.messagingServiceSid, Body: message.body });
  let res: Response;
  try {
    res = await doFetch(messagesUrl(config.accountSid), {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.accountSid}:${config.authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(options.timeoutMs ?? TWILIO_TIMEOUT_MS),
    });
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    return { ok: false, kind: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network' };
  }
  let body: Record<string, unknown> | null = null;
  try {
    body = asRecord(await res.json());
  } catch {
    body = null;
  }
  if (!res.ok) {
    // Twilio's numeric error code (21610, 21211, …) says why; its message is never kept (it can quote the number).
    const code = typeof body?.code === 'number' || typeof body?.code === 'string' ? String(body.code) : undefined;
    return { ok: false, kind: kindForStatus(res.status), status: res.status, ...(code ? { code } : {}) };
  }
  const sid = typeof body?.sid === 'string' && body.sid !== '' ? body.sid : null;
  if (!sid) return { ok: false, kind: 'malformed', status: res.status };
  return { ok: true, sid, status: typeof body?.status === 'string' ? body.status : null };
}

// --- the webhook signature -------------------------------------------------------------------------

/** Twilio's signature for one request: the URL, then each parameter's name and value, sorted by name. */
export function twilioSignature(authToken: string, url: string, params: Iterable<readonly [string, string]>): string {
  const byName = new Map<string, Set<string>>();
  for (const [name, value] of params) {
    const values = byName.get(name) ?? new Set<string>();
    values.add(value);
    byName.set(name, values);
  }
  let data = url;
  for (const name of [...byName.keys()].sort()) {
    for (const value of [...byName.get(name)!].sort()) data += name + value;
  }
  return createHmac('sha1', authToken).update(Buffer.from(data, 'utf8')).digest('base64');
}

/** The URL as given, and with its default port added or taken away, as Twilio's libraries try it. */
export function signatureUrls(raw: string): string[] {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return [raw];
  }
  const port = url.protocol === 'https:' ? '443' : url.protocol === 'http:' ? '80' : '';
  // `URL` drops a default port on its own, so `href` is the form without it. A URL on any other port has one form.
  if (port === '' || url.port !== '') return [...new Set([raw, url.href])];
  return [...new Set([raw, url.href, `${url.protocol}//${url.hostname}:${port}${url.pathname}${url.search}`])];
}

/**
 * Whether `signature` is Twilio's for this request at any of `urls` (the address it may have called, each with and
 * without its default port). False for a missing or empty signature, whatever the token.
 */
export function verifyTwilioSignature(args: { authToken: string; urls: readonly string[]; params: readonly (readonly [string, string])[]; signature: string | undefined }): boolean {
  const got = Buffer.from(args.signature ?? '');
  if (got.length === 0) return false;
  for (const candidate of args.urls.flatMap(signatureUrls)) {
    const want = Buffer.from(twilioSignature(args.authToken, candidate, args.params));
    if (want.length === got.length && timingSafeEqual(want, got)) return true;
  }
  return false;
}
