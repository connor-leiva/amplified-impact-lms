// Twilio's two webhooks for the Messaging Service (D-290). Both are public, signed by Twilio instead of a session.
//
//   POST /api/webhooks/twilio/inbound   a reply to the Messaging Service's numbers (its "Incoming Messages" webhook).
//                                       A STOP word records an opt-out; a START word records an opt-in for a number
//                                       with a consent on record (sms/opt-outs.ts). Anything else is not stored.
//   POST /api/webhooks/twilio/status    a delivery status for a message the app sent (the Service's "Delivery Status
//                                       Callback"), onto its `sms_messages` row (sms/messages.ts).
//
// SIGNATURE FIRST. Every request is checked against `X-Twilio-Signature` (integrations/twilio.ts) with
// `TWILIO_AUTH_TOKEN` before anything is read or written. With no header, or a wrong one, the answer is 403 and
// nothing happens; with no token set, 503. The URL signed is the one Twilio called: this request's scheme (Railway's
// `x-forwarded-proto`, through the one trusted hop), host and path, or the same path on `APP_URL`, whichever matches.
//
// NO REPLIES OF OUR OWN. The inbound answer is always an empty TwiML `<Response/>`: Twilio's Advanced Opt-Out sends
// the STOP, START and HELP replies, and the app sends none, to a keyword or to anything else.
//
// STOP AND START RUN WHATEVER SMS_ENABLED SAYS. The gate is for what the app sends; an opt-out is always recorded
// and always reaches GoHighLevel.
//
// PRIVACY. Logs carry Twilio's SIDs, the keyword, the outcome and the number masked to its last four digits; never
// a message body, a whole number or the token.

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { maskSmsPhone, smsKeyword } from '@ai/core/sms-messaging';
import { getDb } from '../db/client';
import type { Database } from '../db/client';
import { clock } from '../lib/clock';
import { readTwilioAuthToken, verifyTwilioSignature } from '../integrations/twilio';
import { errorReason, recordTwilioStatus } from '../sms/messages';
import { recordKeyword } from '../sms/opt-outs';

export const TWILIO_INBOUND_PATH = '/api/webhooks/twilio/inbound';
export const TWILIO_STATUS_PATH = '/api/webhooks/twilio/status';
/** Twilio's webhooks are a few kilobytes of form fields. */
export const TWILIO_WEBHOOK_BODY_LIMIT = 64 * 1024;
/** The answer to an inbound message: nothing to send back. */
export const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';

const E164 = /^[+][0-9]{8,15}$/;

export interface TwilioWebhookOptions {
  /** The Auth Token, read on each request so a rotated token needs no restart. */
  authToken?: () => string | null;
  /** `APP_URL`, the other address Twilio may have signed. */
  appUrl?: () => string | undefined;
  db?: () => Database;
  now?: () => number;
}

/** Where Twilio called: this request's own scheme, host and path, and the same path on `APP_URL`. */
export function signedUrls(req: Pick<FastifyRequest, 'protocol' | 'headers' | 'url'>, appUrl: string | undefined): string[] {
  const urls = [`${req.protocol}://${req.headers.host ?? 'localhost'}${req.url}`];
  if (appUrl) {
    try {
      urls.push(new URL(req.url, appUrl).href);
    } catch {
      // A malformed APP_URL is not a second address.
    }
  }
  return urls;
}

export async function registerTwilioWebhooks(app: FastifyInstance, options: TwilioWebhookOptions = {}): Promise<void> {
  const tokenOf = options.authToken ?? (() => readTwilioAuthToken());
  const appUrlOf = options.appUrl ?? (() => process.env.APP_URL);
  const dbOf = options.db ?? getDb;
  const now = options.now ?? (() => clock.now());

  /** The request's form fields if Twilio signed it; otherwise the reply already sent. */
  const signed = (req: FastifyRequest, reply: FastifyReply, hook: string): URLSearchParams | FastifyReply => {
    const token = tokenOf();
    if (!token) {
      req.log.error({ hook }, 'twilio webhook: TWILIO_AUTH_TOKEN is not set; refused with 503');
      return reply.code(503).send({ error: 'Not configured.' });
    }
    const raw = typeof req.body === 'string' ? req.body : '';
    const isForm = (req.headers['content-type'] ?? '').toLowerCase().startsWith('application/x-www-form-urlencoded');
    const params = new URLSearchParams(isForm ? raw : '');
    const header = req.headers['x-twilio-signature'];
    const signature = typeof header === 'string' ? header : undefined;
    if (!verifyTwilioSignature({ authToken: token, urls: signedUrls(req, appUrlOf()), params: [...params], signature })) {
      req.log.warn({ hook, signed: signature !== undefined }, 'twilio webhook: refused, not signed by Twilio');
      return reply.code(403).send({ error: signature === undefined ? 'Missing signature.' : 'Bad signature.' });
    }
    return params;
  };

  await app.register(async (scope) => {
    // The signature covers the fields exactly as Twilio sent them, so this scope keeps the raw body.
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', { parseAs: 'string', bodyLimit: TWILIO_WEBHOOK_BODY_LIMIT }, (_req, body, done) => done(null, body));

    scope.post(TWILIO_INBOUND_PATH, { bodyLimit: TWILIO_WEBHOOK_BODY_LIMIT, config: { rateLimit: false } }, async (req, reply): Promise<FastifyReply> => {
      const params = signed(req, reply, 'inbound');
      if (!(params instanceof URLSearchParams)) return params;
      const twiml = () => reply.code(200).type('text/xml').send(EMPTY_TWIML);

      const from = (params.get('From') ?? '').trim();
      const messageSid = (params.get('MessageSid') ?? params.get('SmsSid') ?? '').trim();
      const keyword = smsKeyword(params.get('Body'), params.get('OptOutType'));
      if (keyword === null) return twiml();
      if (!E164.test(from) || messageSid === '') {
        req.log.warn({ sid: messageSid || undefined, keyword: keyword.keyword }, 'twilio webhook: a keyword with no usable number or MessageSid; not recorded');
        return twiml();
      }
      try {
        const result = await recordKeyword(dbOf(), { messageSid, phone: from, keyword }, now());
        if (result.kind === 'duplicate') return twiml();
        req.log.info(
          { sid: messageSid, from: maskSmsPhone(from), keyword: keyword.keyword, outcome: result.outcome, consented: result.consented, suppressed: result.suppressed },
          `twilio webhook: ${keyword.kind.toUpperCase()} recorded`,
        );
        return twiml();
      } catch (err: unknown) {
        req.log.error({ sid: messageSid, keyword: keyword.keyword, reason: errorReason(err) }, 'twilio webhook: the reply could not be recorded');
        return reply.code(500).send({ error: 'Failed; retry.' });
      }
    });

    scope.post(TWILIO_STATUS_PATH, { bodyLimit: TWILIO_WEBHOOK_BODY_LIMIT, config: { rateLimit: false } }, async (req, reply): Promise<FastifyReply> => {
      const params = signed(req, reply, 'status');
      if (!(params instanceof URLSearchParams)) return params;
      const sid = (params.get('MessageSid') ?? params.get('SmsSid') ?? '').trim();
      const status = (params.get('MessageStatus') ?? params.get('SmsStatus') ?? '').trim().toLowerCase();
      const errorCode = (params.get('ErrorCode') ?? '').trim() || null;
      if (sid === '' || status === '') return reply.code(200).send({ received: true, ignored: true });
      try {
        const result = await recordTwilioStatus(dbOf(), { sid, status, errorCode }, now());
        if (result !== 'unchanged') req.log.info({ sid, status, errorCode, result }, 'twilio webhook: delivery status');
        return reply.code(200).send({ received: true });
      } catch (err: unknown) {
        req.log.error({ sid, status, reason: errorReason(err) }, 'twilio webhook: the status could not be recorded');
        return reply.code(500).send({ error: 'Failed; retry.' });
      }
    });
  });
}
