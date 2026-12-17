// The short join link is gated. A signed-out tap goes to sign-in and back. A signed-in person who
// is not on the cohort roster never receives the Zoom URL. A roster learner, or an Owner or Admin,
// is redirected once Join is open.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { isJoinCode, seedForDatabase, sessionJoinCode } from '@ai/core';
import { build } from '../src/app';
import type { App } from '../src/app';
import { accounts, plans, sessionJoinClicks, sessions } from '../src/db/schema';
import { resetDatabase, testDatabase } from './helpers';

const at = (instant: number): void => {
  process.env.FIXED_NOW = new Date(instant).toISOString();
};

const leak = (res: { headers: Record<string, unknown>; body: string }, secret: string) => {
  const location = String(res.headers.location ?? '');
  expect(location).not.toContain(secret);
  expect(location).not.toContain('zoom.us');
  expect(res.body).not.toContain(secret);
  expect(res.body).not.toContain('zoom.us');
};

describe('short session join link', () => {
  let app: App;
  let start = 0;
  let mins = 0;
  let zoom = '';
  let code = '';
  const cookies = new Map<string, string>();

  beforeAll(async () => {
    const handle = await testDatabase();
    await resetDatabase(seedForDatabase('live'));
    const [row] = await handle.select().from(sessions).where(eq(sessions.id, 'dec26-s3'));
    if (!row) throw new Error('dec26-s3 is missing from the live seed');
    start = row.start;
    mins = row.mins;
    zoom = row.zoom;
    code = sessionJoinCode(row.id);
    expect(isJoinCode(code)).toBe(true);
    expect(zoom.startsWith('https://zoom.us/')).toBe(true);
    const created = Date.parse('2026-11-12T10:00:00-06:00');
    await handle.insert(accounts).values({
      id: 'acct_northline',
      teamId: 'northline',
      ownerUserId: 'u_alex',
      ownerEmail: 'alex@northlinerealty.com',
      name: 'Northline',
      createdAt: created,
    });
    await handle.insert(plans).values({
      id: 'plan_northline',
      accountId: 'acct_northline',
      kind: 'cohort',
      option: 'full',
      seats: 7,
      cohortId: 'dec26',
      status: 'active',
      startsAt: created,
      orderId: 'ord_northline_join',
      createdAt: created,
    });
    const minter = await build({ logger: false });
    for (const id of ['u_alex', 'u_jamie', 'st1']) cookies.set(id, await minter.signInAs(id));
    await minter.close();
  });

  beforeEach(async () => {
    await (await testDatabase()).execute(sql`truncate table session_join_clicks restart identity`);
    app = await build({ logger: false });
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(() => {
    delete process.env.FIXED_NOW;
  });

  const get = (url: string, cookie?: string) => app.inject({ method: 'GET', url, ...(cookie ? { headers: { cookie } } : {}) });

  async function clicks() {
    return (await testDatabase()).select().from(sessionJoinClicks);
  }

  it('sends a signed-out visitor to sign in and back, and does not reveal the Zoom URL', async () => {
    at(start - 14 * 60_000);
    const res = await get(`/j/${code}`);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`/sign-in?next=${encodeURIComponent(`/j/${code}`)}`);
    leak(res, zoom);
    expect(await clicks()).toEqual([]);
    const bad = await get('/j/notacode');
    expect(bad.statusCode).toBe(302);
    expect(bad.headers.location).toBe('/sign-in');
    leak(bad, zoom);
  });

  it('refuses a signed-in learner who is not on the roster, with no Zoom URL in the body or headers', async () => {
    at(start - 14 * 60_000);
    const res = await get(`/j/${code}`, cookies.get('u_jamie'));
    expect(res.statusCode).toBe(204);
    expect(res.headers['x-join-page']).toBe('denied');
    expect(res.headers.location).toBeUndefined();
    leak(res, zoom);
    expect((await clicks())[0]).toMatchObject({ userId: 'u_jamie', via: 'session', sessionId: 'dec26-s3' });
    const read = await get(`/api/join-link/${code}`, cookies.get('u_jamie'));
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({ state: 'denied' });
    leak(read, zoom);
  });

  it('holds a roster learner before Join opens, then redirects to Zoom, and logs the tap once', async () => {
    at(start - 16 * 60_000);
    const early = await get(`/j/${code}`, cookies.get('u_alex'));
    expect(early.statusCode).toBe(204);
    expect(early.headers['x-join-page']).toBe('wait');
    leak(early, zoom);
    expect(await clicks()).toHaveLength(1);
    const again = await get(`/j/${code}?c=1`, cookies.get('u_alex'));
    expect(again.headers['x-join-page']).toBe('wait');
    expect(await clicks()).toHaveLength(1);
    const read = await get(`/api/join-link/${code}`, cookies.get('u_alex'));
    expect(read.json()).toMatchObject({ state: 'wait', title: expect.any(String) });
    leak(read, zoom);

    at(start - 14 * 60_000);
    const open = await get(`/j/${code}`, cookies.get('u_alex'));
    expect(open.statusCode).toBe(302);
    expect(open.headers.location).toBe(zoom);
    expect(open.headers['referrer-policy']).toBe('no-referrer');
  });

  it('lets an Owner through, and sends a finished session to its replay or to sessions', async () => {
    at(start - 14 * 60_000);
    const owner = await get(`/j/${code}`, cookies.get('st1'));
    expect(owner.statusCode).toBe(302);
    expect(owner.headers.location).toBe(zoom);

    at(start + mins * 60_000 + 1000);
    const done = await get(`/j/${code}`, cookies.get('u_alex'));
    expect(done.statusCode).toBe(302);
    expect(done.headers.location).toBe('/sessions');
    leak(done, zoom);

    const handle = await testDatabase();
    const replay = 'https://zoom.us/rec/share/short-join';
    await handle.update(sessions).set({ replay: 'ready', replayUrl: replay }).where(eq(sessions.id, 'dec26-s3'));
    try {
      const res = await get(`/j/${code}`, cookies.get('u_alex'));
      expect(res.headers.location).toBe(replay);
      const refused = await get(`/j/${code}`, cookies.get('u_jamie'));
      expect(refused.headers.location).toBeUndefined();
      leak(refused, zoom);
      expect(String(refused.headers.location ?? '') + refused.body).not.toContain(replay);
    } finally {
      await handle.update(sessions).set({ replay: null, replayUrl: null }).where(eq(sessions.id, 'dec26-s3'));
    }
  });

  it('falls back to sessions when an allowed learner has no Zoom link', async () => {
    at(start - 14 * 60_000);
    const handle = await testDatabase();
    await handle.update(sessions).set({ zoom: '' }).where(eq(sessions.id, 'dec26-s3'));
    try {
      const res = await get(`/j/${code}`, cookies.get('u_alex'));
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe('/sessions');
    } finally {
      await handle.update(sessions).set({ zoom }).where(eq(sessions.id, 'dec26-s3'));
    }
  });

  it('answers 401 on the read with no cookie', async () => {
    const res = await get(`/api/join-link/${code}`);
    expect(res.statusCode).toBe(401);
    leak(res, zoom);
  });

  it('is append-only', async () => {
    const handle = await testDatabase();
    const refusal = (p: Promise<unknown>) =>
      p.then(
        () => 'no error',
        (e: { cause?: { message?: string }; message: string }) => e.cause?.message ?? e.message,
      );
    expect(await refusal(handle.execute(sql`update session_join_clicks set via = 'session'`))).toMatch(/append-only: UPDATE/);
    expect(await refusal(handle.execute(sql`delete from session_join_clicks where false`))).toMatch(/append-only: DELETE/);
  });
});
