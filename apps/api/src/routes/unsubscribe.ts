// D-279: the CAN-SPAM unsubscribe for non-transactional email (announcements and the weekly digest).
//
//   GET  /api/email/unsubscribe?t=<token>   the footer link: one page with one Unsubscribe button. A GET never writes,
//                                           so a mail scanner that opens every link cannot unsubscribe anyone.
//   POST /api/email/unsubscribe?t=<token>   that button, or a mail client's one-click unsubscribe (RFC 8058, body
//                                           `List-Unsubscribe=One-Click`): records the opt-out and says so.
//
// The token names the address and is signed (`email/unsubscribe.ts`), so no sign-in is needed and nobody can
// unsubscribe an address they were not sent. An opt-out is kept in `email_opt_outs` and the transport reads it before
// every non-transactional send. Account emails and receipts are unaffected, and the page says so.
//
// The page is plain HTML with inline styles (no script), in the email's colours (`EMAIL_TOKENS`, generated from the
// design tokens), so it needs nothing from the strict CSP beyond what it already allows.

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { SUPPORT_EMAIL } from '@ai/core/offer';
import { recordOptOut } from '../email/opt-outs';
import type { OptOutSource } from '../email/opt-outs';
import { EMAIL_FONT_STACK, EMAIL_TOKENS as T } from '../email/tokens';
import { UNSUBSCRIBE_PATH, verifyUnsubscribeToken } from '../email/unsubscribe';

export const UNSUBSCRIBE_COPY = {
  title: 'Unsubscribe',
  ask: 'Stop announcements and digests from Amplified Impact to this address?',
  button: 'Unsubscribe',
  done: 'You’re unsubscribed.',
  doneBody: 'We won’t send announcements or digests to this address again. Account emails and receipts still come.',
  invalid: 'This unsubscribe link isn’t valid.',
  invalidBody: `Email ${SUPPORT_EMAIL} and we’ll take you off the list.`,
} as const;

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function page(heading: string, body: string, form?: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(UNSUBSCRIBE_COPY.title)} | Amplified Impact</title>
</head>
<body style="margin:0;padding:32px 16px;background:${T['bg-canvas']};color:${T['text-primary']};font-family:${esc(EMAIL_FONT_STACK)}">
<main style="box-sizing:border-box;max-width:560px;margin:0 auto;padding:32px;border-radius:16px;border:1px solid ${T['line-default']};background:${T['bg-surface']}">
<h1 style="margin:0;font-size:26px;line-height:32px;font-weight:600;letter-spacing:-0.02em">${esc(heading)}</h1>
<p style="margin:6px 0 0;font-size:14px;line-height:20px;color:${T['text-secondary']}">${esc(body)}</p>
${form ?? ''}
</main>
</body>
</html>`;
}

function askForm(token: string): string {
  return (
    `<form method="post" action="${esc(UNSUBSCRIBE_PATH)}?t=${esc(encodeURIComponent(token))}" style="margin:24px 0 0">` +
    `<button type="submit" style="box-sizing:border-box;height:40px;padding:0 16px;border-radius:8px;border:1px solid transparent;` +
    `background:${T['action-primary']};color:${T['action-on-primary']};font:inherit;font-size:14px;font-weight:600;cursor:pointer">` +
    `${esc(UNSUBSCRIBE_COPY.button)}</button></form>`
  );
}

const tokenOf = (req: FastifyRequest): unknown => (req.query as { t?: unknown } | undefined)?.t;

const html = (reply: FastifyReply, code: number, body: string): FastifyReply =>
  reply.code(code).header('cache-control', 'no-store').header('x-robots-tag', 'noindex').type('text/html; charset=utf-8').send(body);

export interface UnsubscribeOptions {
  /** Where an opt-out is written. Defaults to `email_opt_outs`. */
  record?: (email: string, source: OptOutSource) => Promise<void>;
}

export async function registerUnsubscribeRoutes(app: FastifyInstance, options: UnsubscribeOptions = {}): Promise<void> {
  const record = options.record ?? ((email: string, source: OptOutSource) => recordOptOut(email, source));

  await app.register(async (scope) => {
    // The form posts `application/x-www-form-urlencoded`, and a one-click unsubscribe posts that or
    // `multipart/form-data`. The body is never needed (the token is in the URL), so any body is read and dropped.
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', { parseAs: 'string', bodyLimit: 4 * 1024 }, (_req, body, done) => done(null, body));

    scope.get(UNSUBSCRIBE_PATH, async (req, reply): Promise<FastifyReply> => {
      const token = tokenOf(req);
      if (!verifyUnsubscribeToken(token)) return html(reply, 400, page(UNSUBSCRIBE_COPY.invalid, UNSUBSCRIBE_COPY.invalidBody));
      return html(reply, 200, page(UNSUBSCRIBE_COPY.title, UNSUBSCRIBE_COPY.ask, askForm(token as string)));
    });

    scope.post(UNSUBSCRIBE_PATH, async (req, reply): Promise<FastifyReply> => {
      const email = verifyUnsubscribeToken(tokenOf(req));
      if (!email) return html(reply, 400, page(UNSUBSCRIBE_COPY.invalid, UNSUBSCRIBE_COPY.invalidBody));
      const oneClick = typeof req.body === 'string' && /(^|&)List-Unsubscribe=One-Click(&|$)/.test(req.body);
      await record(email, oneClick ? 'one-click' : 'link');
      req.log.info({ source: oneClick ? 'one-click' : 'link' }, 'email unsubscribe recorded');
      return html(reply, 200, page(UNSUBSCRIBE_COPY.done, UNSUBSCRIBE_COPY.doneBody));
    });
  });
}
