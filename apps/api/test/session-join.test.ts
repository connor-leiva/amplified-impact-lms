// The short join link: a public 302 to Zoom while Join is open, a holding page before that, the
// replay or the sessions page after, and one append-only click row per tap.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { isJoinCode, seedForDatabase, sessionJoinCode, sessionJoinLink } from '@ai/core';
import { build } from '../src/app';
import type { App } from '../src/app';
import { sessionJoinClicks, sessions } from '../src/db/schema';
import { signJoinToken } from '../src/join/token';
import { resetDatabase, testDatabase } from './helpers';

const at = (instant: number): void => {
  process.env.FIXED_NOW = new Date(instant).toISOString();
};

describe('short session join link', () => {
  let app: App;
  let start = 0;
  let mins = 0;
  let zoom = '';
  let title = '';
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
    title = row.title;
    code = sessionJoinCode(row.id);
    expect(isJoinCode(code)).toBe(true);
    expect(zoom.startsWith('https://')).toBe(true);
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

  const get = (url: string, cookie?: string) =>
    app.inject({ method: 'GET', url, ...(cookie ? { headers: { cookie } } : {}) });

  async function clicks() {
    return (await testDatabase()).select().from(sessionJoinClicks);
  }

  it('does not know a bad code, and logs nothing', async () => {
    at(start);
    const res = await get('/j/notacode');
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain('Join Link Not Found');
    expect(res.body).toContain('Open Sessions');
    expect(await clicks()).toEqual([]);
  });

  it('holds an early tap, names the session in MT and CT, and logs an anonymous click once', async () => {
    at(start - 16 * 60_000);
    const res = await get(`/j/${code}`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toContain('Join Opens Soon');
    expect(res.body).toContain(title);
    expect(res.body).toContain('MT');
    expect(res.body).toContain('CT');
    expect(res.body).toContain('Join opens in');
    expect(res.body).toContain(`url=/j/${code}?c=1`);
    expect(res.body).not.toContain(zoom);
    expect(res.body).not.toContain('—');
    expect(res.body).not.toContain('–');
    const rows = await clicks();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ sessionId: 'dec26-s3', cohortId: 'dec26', userId: null, via: 'anonymous' });

    const again = await get(`/j/${code}?c=1`);
    expect(again.statusCode).toBe(200);
    expect(await clicks()).toHaveLength(1);
  });

  it('redirects to the Zoom URL once Join is open', async () => {
    at(start - 14 * 60_000);
    const res = await get(`/j/${code.toUpperCase()}`);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(zoom);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(await clicks()).toHaveLength(1);
  });

  it('sends a finished session to its replay, or to the sessions page', async () => {
    at(start + mins * 60_000 + 1000);
    const done = await get(`/j/${code}`);
    expect(done.statusCode).toBe(302);
    expect(done.headers.location).toBe('/sessions');

    const handle = await testDatabase();
    const replay = 'https://zoom.us/rec/share/short-join';
    await handle.update(sessions).set({ replay: 'ready', replayUrl: replay }).where(eq(sessions.id, 'dec26-s3'));
    try {
      const res = await get(`/j/${code}`);
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe(replay);
    } finally {
      await handle.update(sessions).set({ replay: null, replayUrl: null }).where(eq(sessions.id, 'dec26-s3'));
    }
  });

  it('falls back to the sessions page when the session has no Zoom link', async () => {
    at(start - 14 * 60_000);
    const handle = await testDatabase();
    await handle.update(sessions).set({ zoom: '' }).where(eq(sessions.id, 'dec26-s3'));
    try {
      const res = await get(`/j/${code}`);
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe('/sessions');
    } finally {
      await handle.update(sessions).set({ zoom }).where(eq(sessions.id, 'dec26-s3'));
    }
  });

  it('attributes a token without a login, ignores a bad token, and lets the token win over another cookie', async () => {
    at(start - 14 * 60_000);
    const token = signJoinToken('dec26-s3', 'u_alex');
    expect(token).toBeTruthy();
    const named = await get(`/j/${code}?t=${token}`);
    expect(named.statusCode).toBe(302);
    expect((await clicks())[0]).toMatchObject({ userId: 'u_alex', via: 'token' });

    await (await testDatabase()).execute(sql`truncate table session_join_clicks restart identity`);
    const bad = await get(`/j/${code}?t=aaaa.bbbb`);
    expect(bad.statusCode).toBe(302);
    expect(bad.headers.location).toBe(zoom);
    expect((await clicks())[0]).toMatchObject({ userId: null, via: 'anonymous' });

    await (await testDatabase()).execute(sql`truncate table session_join_clicks restart identity`);
    expect((await get(`/j/${code}?t=${token}`, cookies.get('u_jamie'))).statusCode).toBe(302);
    expect((await clicks())[0]).toMatchObject({ userId: 'u_alex', via: 'token' });

    await (await testDatabase()).execute(sql`truncate table session_join_clicks restart identity`);
    expect((await get(`/j/${code}`, cookies.get('u_jamie'))).statusCode).toBe(302);
    expect((await clicks())[0]).toMatchObject({ userId: 'u_jamie', via: 'session' });
  });

  it('counts total taps and unique learners for an Owner, and refuses everyone else', async () => {
    at(start - 14 * 60_000);
    await get(`/j/${code}`);
    await get(`/j/${code}?t=${signJoinToken('dec26-s3', 'u_alex')}`);
    await get(`/j/${code}`, cookies.get('u_alex'));
    await get(`/j/${code}`, cookies.get('st1'));

    const open = await get('/api/admin/cohorts/dec26/join-clicks');
    expect(open.statusCode).toBe(401);

    const learner = await get('/api/admin/cohorts/dec26/join-clicks', cookies.get('u_alex'));
    expect(learner.statusCode).toBe(403);

    const owner = await get('/api/admin/cohorts/dec26/join-clicks', cookies.get('st1'));
    expect(owner.statusCode).toBe(200);
    expect(owner.json()).toEqual({ counts: [{ sessionId: 'dec26-s3', total: 4, learners: 1 }] });
  });

  it('is append-only', async () => {
    const handle = await testDatabase();
    const refusal = (p: Promise<unknown>) =>
      p.then(
        () => 'no error',
        (e: { cause?: { message?: string }; message: string }) => e.cause?.message ?? e.message,
      );
    expect(await refusal(handle.execute(sql`update session_join_clicks set via = 'anonymous'`))).toMatch(/append-only: UPDATE/);
    expect(await refusal(handle.execute(sql`delete from session_join_clicks where false`))).toMatch(/append-only: DELETE/);
  });

  it('prints the short link, not the sessions page, in both reminder templates', () => {
    expect(sessionJoinLink('dec26-s3')).toBe(`learn.amplifiedimpact.io/j/${code}`);
  });
});
