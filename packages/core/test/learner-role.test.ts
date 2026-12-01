import { describe, expect, it } from 'vitest';
import { mayEditIntake } from '../src/intake';
import { LEARNER_ROLE_ERRORS, learnerRoleChange, salesAgentCap, teamSeatRoleOf } from '../src/learner-role';
import type { LearnerRoleMember } from '../src/learner-role';

const owner: LearnerRoleMember = { id: 'u_alex', name: 'Alex Morgan', role: 'Team Owner' };
const lead: LearnerRoleMember = { id: 'u_priya', name: 'Priya Shah', role: 'Operations Lead' };
const agent: LearnerRoleMember = { id: 'u_michael', name: 'Michael Grant', role: 'Sales Agent' };

const change = (
  members: LearnerRoleMember[],
  userId: string,
  role: unknown,
  over: { seats?: number; ownerId?: string | null; kind?: string; teamId?: string | null } = {},
) =>
  learnerRoleChange({
    userId,
    kind: over.kind ?? 'learner',
    teamId: over.teamId === undefined ? 'northline' : over.teamId,
    ownerId: over.ownerId === undefined ? 'u_alex' : over.ownerId,
    members,
    seats: over.seats ?? 7,
    role,
  });

describe('learnerRoleChange', () => {
  it('reads the stored role and the learner-facing name as the same seat', () => {
    expect(teamSeatRoleOf('Operations Lead')).toBe('Operations Lead');
    expect(teamSeatRoleOf('AI Implementer')).toBe('Operations Lead');
    expect(teamSeatRoleOf('Team owner')).toBe('Team Owner');
    expect(teamSeatRoleOf('Sales agent')).toBe('Sales Agent');
    expect(teamSeatRoleOf('Agent')).toBeNull();
  });

  it('moves a Sales Agent to Operations Lead when that seat is empty, which opens Week 0 intake', () => {
    const out = change([owner, agent], 'u_michael', 'Operations Lead');
    expect(out).toEqual({ ok: true, role: 'Operations Lead', changed: true, before: 'Sales Agent', setOwnerId: null });
    expect(mayEditIntake('Sales Agent')).toBe(false);
    expect(out.ok && mayEditIntake(out.role)).toBe(true);
  });

  it('accepts the learner-facing name for that same seat', () => {
    const out = change([owner, agent], 'u_michael', 'AI Implementer');
    expect(out.ok && out.role).toBe('Operations Lead');
  });

  it('refuses a second Operations Lead and names who holds it', () => {
    const out = change([owner, lead, agent], 'u_michael', 'Operations Lead');
    expect(out).toEqual({ ok: false, status: 'refused', error: 'This team already has an Operations Lead (Priya Shah).' });
  });

  it('refuses a second Team Owner and does not move the recorded owner', () => {
    const out = change([owner, lead, agent], 'u_michael', 'Team Owner');
    expect(out).toEqual({ ok: false, status: 'refused', error: 'This team already has a Team Owner (Alex Morgan).' });
  });

  it('refuses to demote the only Team Owner', () => {
    const out = change([owner, lead, agent], 'u_alex', 'Sales Agent');
    expect(out).toEqual({ ok: false, status: 'refused', error: LEARNER_ROLE_ERRORS.owner });
  });

  it('fills an empty Team Owner seat and records that person as the owner', () => {
    const out = change([lead, agent], 'u_michael', 'Team Owner', { ownerId: null });
    expect(out).toEqual({ ok: true, role: 'Team Owner', changed: true, before: 'Sales Agent', setOwnerId: 'u_michael' });
    expect(out.ok && mayEditIntake(out.role)).toBe(true);
  });

  it('demotes an extra Team Owner and points the record at the one who remains', () => {
    const extra: LearnerRoleMember = { id: 'u_extra', name: 'Extra Owner', role: 'Team Owner' };
    const out = change([owner, extra, agent], 'u_alex', 'Sales Agent', { ownerId: 'u_alex' });
    expect(out).toEqual({ ok: true, role: 'Sales Agent', changed: true, before: 'Team Owner', setOwnerId: 'u_extra' });
    const other = change([owner, extra, agent], 'u_extra', 'Sales Agent', { ownerId: 'u_alex' });
    expect(other).toMatchObject({ ok: true, changed: true, setOwnerId: null });
  });

  it('leaves a role that is already held, including the mockup’s spelling', () => {
    expect(change([owner, lead, agent], 'u_michael', 'Sales Agent')).toMatchObject({ ok: true, changed: false, setOwnerId: null });
    const mock: LearnerRoleMember = { ...owner, role: 'Team owner' };
    expect(change([mock], 'u_alex', 'Team Owner')).toMatchObject({ ok: true, changed: false });
  });

  it('refuses Agent, a person with no team, and a staff member', () => {
    expect(change([owner, agent], 'u_michael', 'Agent')).toEqual({ ok: false, status: 'refused', error: LEARNER_ROLE_ERRORS.agent });
    expect(change([agent], 'u_michael', 'Sales Agent', { teamId: null })).toEqual({
      ok: false,
      status: 'refused',
      error: LEARNER_ROLE_ERRORS.noTeam,
    });
    expect(change([owner], 'u_alex', 'Sales Agent', { kind: 'staff' })).toEqual({
      ok: false,
      status: 'refused',
      error: LEARNER_ROLE_ERRORS.staff,
    });
    const bad = change([owner], 'u_alex', 'Superuser');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.status).toBe('invalid');
  });

  it('moves someone off Agent onto a free team seat', () => {
    const solo: LearnerRoleMember = { id: 'u_agent', name: 'Uma Utah', role: 'Agent' };
    const out = change([owner, solo], 'u_agent', 'Sales Agent');
    expect(out).toMatchObject({ ok: true, role: 'Sales Agent', changed: true, setOwnerId: null });
  });

  it('uses the Sales Agent cap the team would have after the change', () => {
    expect(salesAgentCap(2, true)).toBe(0);
    expect(salesAgentCap(2, false)).toBe(1);
    // seats 2, an owner, an Operations Lead, and a Sales Agent. Moving the lead onto Sales Agent
    // would make two agents against a cap of 1.
    const out = change([owner, lead, agent], 'u_priya', 'Sales Agent', { seats: 2 });
    expect(out).toEqual({ ok: false, status: 'refused', error: 'This team’s plan includes 1 Sales Agent.' });
    // The same move is free once the extra agent is not there: the cap rises when the lead seat empties.
    const open = change([owner, lead], 'u_priya', 'Sales Agent', { seats: 2 });
    expect(open).toMatchObject({ ok: true, role: 'Sales Agent', changed: true });
    expect(open.ok && mayEditIntake(open.role)).toBe(false);
  });
});
