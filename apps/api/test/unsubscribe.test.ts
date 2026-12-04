// D-279: CAN-SPAM. The footer link and a mail client's one-click unsubscribe record an opt-out, and the transport sends
// no announcement or weekly digest to that address again. Account emails are unaffected.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { build } from '../src/app';
import type { App } from '../src/app';
import type { Database } from '../src/db/client';
import { emailOptOuts } from '../src/db/schema';
import { isOptedOut } from '../src/email/opt-outs';
import { outbox, resetOutbox, send } from '../src/email/transport';
import { DEFAULT_POSTAL_ADDRESS, UNSUBSCRIBE_PATH, postalAddress, unsubscribeToken, unsubscribeUrl, verifyUnsubscribeToken } from '../src/email/unsubscribe';
import { resetDatabase, testDatabase } from './helpers';

const ADDRESS = 'dana.reader@example.test';

let db: Database;
let app: App;
let savedAppUrl: string | undefined;

beforeAll(async () => {
  savedAppUrl = process.env.APP_URL;
  process.env.APP_URL = 'https://learn.example.test';
  db = await testDatabase();
  app = await build({ logger: false });
});

afterAll(async () => {
  if (savedAppUrl === undefined) delete process.env.APP_URL;
  else process.env.APP_URL = savedAppUrl;
  await app?.close();
});

beforeEach(async () => {
  resetOutbox();
  await resetDatabase();
});

const path = (token: string) => `${UNSUBSCRIBE_PATH}?t=${encodeURIComponent(token)}`;

describe('the unsubscribe token', () => {
  it('names the address, lower-cased, and refuses anything altered', () => {
    const t = unsubscribeToken('Dana.Reader@Example.TEST', 'k'.repeat(32));
    expect(verifyUnsubscribeToken(t, 'k'.repeat(32))).toBe(ADDRESS);
    expect(verifyUnsubscribeToken(t, 'j'.repeat(32))).toBeNull();
    const [addr, sig] = t.split('.');
    const other = Buffer.from('someone@example.test').toString('base64url');
    expect(verifyUnsubscribeToken(`${other}.${sig}`, 'k'.repeat(32))).toBeNull();
    expect(verifyUnsubscribeToken(`${addr}.${'A'.repeat(32)}`, 'k'.repeat(32))).toBeNull();
    for (const bad of [undefined, '', 'x', 42, `${addr}.`]) expect(verifyUnsubscribeToken(bad, 'k'.repeat(32))).toBeNull();
  });

  it('reads the postal address from EMAIL_POSTAL_ADDRESS, or the published one', () => {
    expect(postalAddress({})).toBe(DEFAULT_POSTAL_ADDRESS);
    expect(postalAddress({ EMAIL_POSTAL_ADDRESS: '  ' })).toBe(DEFAULT_POSTAL_ADDRESS);
    expect(postalAddress({ EMAIL_POSTAL_ADDRESS: 'PO Box 1, Farmington, UT' })).toBe('PO Box 1, Farmington, UT');
  });
});

describe('GET and POST /api/email/unsubscribe', () => {
  it('GET shows one Unsubscribe button and writes nothing, so a link scanner cannot unsubscribe anyone', async () => {
    const res = await app.inject({ method: 'GET', url: path(unsubscribeToken(ADDRESS)) });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('Stop announcements and digests from Amplified Impact to this address?');
    expect(res.body).toContain(`<form method="post" action="${UNSUBSCRIBE_PATH}?t=`);
    expect(res.body).not.toContain('<script');
    expect(await db.select().from(emailOptOuts)).toEqual([]);
  });

  it('POST from the page records the opt-out, once', async () => {
    const url = path(unsubscribeToken(ADDRESS));
    const res = await app.inject({ method: 'POST', url, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: '' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('You’re unsubscribed.');
    await app.inject({ method: 'POST', url, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: '' });
    const rows = await db.select().from(emailOptOuts);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ email: ADDRESS, source: 'link' });
  });

  it('POST with List-Unsubscribe=One-Click (RFC 8058) records a one-click opt-out', async () => {
    const res = await app.inject({
      method: 'POST',
      url: path(unsubscribeToken(ADDRESS)),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'List-Unsubscribe=One-Click',
    });
    expect(res.statusCode).toBe(200);
    expect((await db.select().from(emailOptOuts))[0]).toMatchObject({ email: ADDRESS, source: 'one-click' });
  });

  it('refuses a token that is not ours, writing nothing', async () => {
    for (const method of ['GET', 'POST'] as const) {
      const res = await app.inject({ method, url: path('bogus.token'), headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: '' });
      expect(res.statusCode, method).toBe(400);
      expect(res.body, method).toContain('This unsubscribe link isn’t valid.');
    }
    expect(await db.select().from(emailOptOuts)).toEqual([]);
  });

  it('then sends that address no announcement and no digest, while account emails still go', async () => {
    const link = unsubscribeUrl(ADDRESS);
    await app.inject({ method: 'POST', url: link.replace('https://learn.example.test', ''), headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: '' });
    expect(await isOptedOut('Dana.Reader@example.test')).toBe(true);

    const announcement = await send({ template: 'announcement', to: ADDRESS, data: { title: 'Room change', body: 'Room 4.' } });
    const digest = await send({ template: 'weekly-digest', to: ADDRESS, data: {} });
    const account = await send({ template: 'reset-password', to: ADDRESS, data: { token: 'tok_1' } });
    expect(announcement).toMatchObject({ ok: true, suppressed: true });
    expect(digest).toMatchObject({ ok: true, suppressed: true });
    expect(account.ok).toBe(true);
    expect(outbox().map((e) => e.template)).toEqual(['reset-password']);

    // Someone else still gets the announcement, with the footer and the headers.
    await send({ template: 'announcement', to: 'other.reader@example.test', data: { title: 'Room change', body: 'Room 4.' } });
    const sent = outbox().at(-1)!;
    expect(sent.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(sent.html).toContain('>Unsubscribe</a>');
    expect(sent.html).toContain(DEFAULT_POSTAL_ADDRESS);
  });
});
