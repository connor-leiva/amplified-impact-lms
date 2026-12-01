// Staff change a learner's team role from the person page.
//
// Owner and Admin (`user.role_change`). One Team Owner and one Operations Lead. Agent is not a seat.
// The only owner stays the owner. Week 0 intake follows the role that was stored (`mayEditIntake`).
// Each change, and each refusal of a real seat, is one audit row. Nothing here is the production database.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { seedForDatabase } from '@ai/core';
import { build } from '../src/app';
import type { App } from '../src/app';
import { auditLog, teams, users } from '../src/db/schema';
import { resetDatabase, testDatabase } from './helpers';

const ORIGIN = 'https://learn.example.com';
const PATH = '/api/console/users';

let app: App;

beforeAll(async () => {
  process.env.APP_URL = ORIGIN;
  await testDatabase();
});
beforeEach(async () => {
  await resetDatabase(seedForDatabase('live'));
  const db = await testDatabase();
  await db.insert(users).values({ id: 'st_admin', email: 'dana@amplifiedimpact.com', name: 'Dana Reyes', kind: 'staff', staffRole: 'Admin' });
  app = await build({ logger: false });
});
afterEach(async () => {
  await app?.close();
});
afterAll(() => {
  delete process.env.APP_URL;
});

const post = async (who: string, userId: string, role: unknown, origin = ORIGIN) => {
  const headers: Record<string, string> = { 'content-type': 'application/json', cookie: await app.signInAs(who) };
  if (origin) headers.origin = origin;
  return app.inject({ method: 'POST', url: `${PATH}/${userId}/role`, headers, payload: { role } });
};

const roleOf = async (id: string) => {
  const db = await testDatabase();
  const [row] = await db.select({ role: users.role, teamId: users.teamId, tier: users.tier }).from(users).where(eq(users.id, id));
  return row;
};

const ownerOf = async (teamId: string) => {
  const db = await testDatabase();
  const [row] = await db.select({ ownerId: teams.ownerId }).from(teams).where(eq(teams.id, teamId));
  return row?.ownerId;
};

const roleAudits = async () => {
  const db = await testDatabase();
  return db.select().from(auditLog).where(eq(auditLog.action, 'user.role_change')).orderBy(asc(auditLog.id));
};

describe('POST /api/console/users/:userId/role', () => {
  it('lets Admin move a Sales Agent to Operations Lead once that seat is free, and intake follows', async () => {
    const taken = await post('st_admin', 'u_michael', 'Operations Lead');
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toEqual({ error: 'This team already has an Operations Lead (Priya Shah).', code: 'learner_role_refused' });
    expect(await roleOf('u_michael')).toMatchObject({ role: 'Sales Agent', teamId: 'northline', tier: 'team' });
    expect((await roleAudits()).map((r) => r.outcome)).toEqual(['denied']);

    const demote = await post('st_admin', 'u_priya', 'Sales Agent');
    expect(demote.statusCode).toBe(200);
    expect(demote.json()).toEqual({ ok: true, role: 'Sales Agent', changed: true });
    expect(await roleOf('u_priya')).toMatchObject({ role: 'Sales Agent' });

    const priya = await app.inject({ method: 'GET', url: '/api/intake', headers: { cookie: await app.signInAs('u_priya') } });
    expect(priya.statusCode).toBe(403);

    const promote = await post('st1', 'u_michael', 'AI Implementer');
    expect(promote.statusCode).toBe(200);
    expect(promote.json()).toEqual({ ok: true, role: 'Operations Lead', changed: true });
    expect(await roleOf('u_michael')).toMatchObject({ role: 'Operations Lead', teamId: 'northline', tier: 'team' });
    const michael = await app.inject({ method: 'GET', url: '/api/intake', headers: { cookie: await app.signInAs('u_michael') } });
    expect(michael.statusCode).toBe(200);

    const back = await post('st_admin', 'u_michael', 'Sales Agent');
    expect(back.json()).toMatchObject({ changed: true, role: 'Sales Agent' });
    const closed = await app.inject({ method: 'GET', url: '/api/intake', headers: { cookie: await app.signInAs('u_michael') } });
    expect(closed.statusCode).toBe(403);

    expect(await roleOf('u_alex')).toMatchObject({ role: 'Team Owner' });
    expect(await ownerOf('northline')).toBe('u_alex');
    const rows = await roleAudits();
    expect(rows.map((r) => [r.outcome, r.targetId, r.actorUserId])).toEqual([
      ['denied', 'u_michael', 'st_admin'],
      ['ok', 'u_priya', 'st_admin'],
      ['ok', 'u_michael', 'st1'],
      ['ok', 'u_michael', 'st_admin'],
    ]);
    expect(rows[2]).toMatchObject({ before: { role: 'Sales Agent' }, after: { role: 'Operations Lead', teamId: 'northline' } });
  });

  it('refuses a second Team Owner and refuses to demote the only one', async () => {
    const grant = await post('st_admin', 'u_michael', 'Team Owner');
    expect(grant.statusCode).toBe(409);
    expect(grant.json().error).toBe('This team already has a Team Owner (Alex Morgan).');
    const demote = await post('st_admin', 'u_alex', 'Sales Agent');
    expect(demote.statusCode).toBe(409);
    expect(demote.json().error).toMatch(/without an owner/);
    expect(await roleOf('u_alex')).toMatchObject({ role: 'Team Owner' });
    expect(await roleOf('u_michael')).toMatchObject({ role: 'Sales Agent' });
    expect(await ownerOf('northline')).toBe('u_alex');
  });

  it('fills an empty owner seat, and demotes an extra owner onto the one who remains', async () => {
    const db = await testDatabase();
    await db.insert(users).values({ id: 'u_solo', email: 'solo@example.test', name: 'Solo Agent', kind: 'learner', tier: 'team', role: 'Sales Agent', teamId: 't_solo', status: 'active' });
    await db.insert(teams).values({ id: 't_solo', name: 'Solo', ownerId: 'u_missing', seats: 2 });
    const filled = await post('st_admin', 'u_solo', 'Team Owner');
    expect(filled.statusCode).toBe(200);
    expect(filled.json()).toMatchObject({ role: 'Team Owner', changed: true });
    expect(await ownerOf('t_solo')).toBe('u_solo');

    await db.insert(users).values({ id: 'u_extra', email: 'extra@example.test', name: 'Extra Owner', kind: 'learner', tier: 'team', role: 'Team Owner', teamId: 'northline', status: 'active' });
    const moved = await post('st_admin', 'u_alex', 'Sales Agent');
    expect(moved.statusCode).toBe(200);
    expect(await roleOf('u_alex')).toMatchObject({ role: 'Sales Agent' });
    expect(await roleOf('u_extra')).toMatchObject({ role: 'Team Owner' });
    expect(await ownerOf('northline')).toBe('u_extra');
    const strand = await post('st_admin', 'u_extra', 'Operations Lead');
    expect(strand.statusCode).toBe(409);
    expect(await ownerOf('northline')).toBe('u_extra');
  });

  it('refuses a Sales Agent seat the plan would not have after the change', async () => {
    const db = await testDatabase();
    await db.insert(teams).values({ id: 't_small', name: 'Small', ownerId: 'u_own', seats: 2 });
    await db.insert(users).values([
      { id: 'u_own', email: 'own@example.test', name: 'Owen Owner', kind: 'learner', tier: 'team', role: 'Team Owner', teamId: 't_small', status: 'active' },
      { id: 'u_ops', email: 'ops@example.test', name: 'Olive Lead', kind: 'learner', tier: 'team', role: 'Operations Lead', teamId: 't_small', status: 'active' },
      { id: 'u_ag', email: 'ag@example.test', name: 'Sam Agent', kind: 'learner', tier: 'team', role: 'Sales Agent', teamId: 't_small', status: 'active' },
    ]);
    const res = await post('st_admin', 'u_ops', 'Sales Agent');
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('This team’s plan includes 1 Sales Agent.');
    expect(await roleOf('u_ops')).toMatchObject({ role: 'Operations Lead' });
  });

  it('is Owner and Admin only, and a same role writes nothing', async () => {
    expect((await post('st4', 'u_michael', 'Sales Agent')).statusCode).toBe(403);
    expect((await post('u_alex', 'u_michael', 'Sales Agent')).statusCode).toBe(403);
    const same = await post('st_admin', 'u_michael', 'Sales Agent');
    expect(same.statusCode).toBe(200);
    expect(same.json()).toEqual({ ok: true, role: 'Sales Agent', changed: false });
    expect(await roleAudits()).toEqual([]);
    expect((await post('st_admin', 'u_michael', 'Agent')).json().error).toMatch(/Agent plan/);
    expect((await post('st_admin', 'u_michael', 'Superuser')).statusCode).toBe(400);
    expect((await post('st_admin', 'u_nobody', 'Sales Agent')).statusCode).toBe(404);
    expect((await post('st_admin', 'u_michael', 'Sales Agent', 'https://evil.example')).statusCode).toBe(403);
    const rows = await roleAudits();
    expect(rows.map((r) => r.outcome)).toEqual(['denied']);
    expect(await roleOf('u_michael')).toMatchObject({ role: 'Sales Agent' });
  });
});
