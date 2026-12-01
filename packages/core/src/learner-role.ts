// A staff change to a learner's team role, from the admin person page.
//
// The Team Hub's `setMemberRole` is the team owner's own control, and it does not check seat caps.
// This is the staff path. It keeps the same seat limits `inviteMember` enforces through `seatCaps`:
// one Team Owner, at most one Operations Lead, and every other seat a Sales Agent. The count is the
// team as it would be after the change, so moving the Operations Lead to Sales Agent is judged
// against the cap with that seat empty.
//
// Team Owner is not transferred. Demoting the only owner would leave `teams.owner_id` pointing at
// someone who is no longer the owner, and assigning a second owner would break the one-owner rule.
// Staff may fill the seat when the team has none, and may demote an extra owner when the team
// already has two (that restores the rule). The recorded owner is updated only in those two cases.
//
// Agent is not a team seat. It comes with the Agent plan, and the Team Hub does not offer it. A
// person who already holds it can be moved onto a team seat when they are on a team; they cannot
// be given Agent from here.

import type { SeatRole } from './seats';

export const TEAM_SEAT_ROLES = ['Team Owner', 'Operations Lead', 'Sales Agent'] as const;
export type TeamSeatRole = (typeof TEAM_SEAT_ROLES)[number];

export const isTeamSeatRole = (v: unknown): v is TeamSeatRole =>
  typeof v === 'string' && (TEAM_SEAT_ROLES as readonly string[]).includes(v);

/**
 * A stored role as a team seat. Admin prints `users.role` as stored ("Sales Agent", and the
 * mockup's "Team owner"). The learner Account page says "AI Implementer" for this same seat.
 * Both spellings are the Operations Lead seat.
 */
const SEAT_ALIASES: Record<string, TeamSeatRole> = {
  'Team Owner': 'Team Owner',
  'Team owner': 'Team Owner',
  'Operations Lead': 'Operations Lead',
  'AI Implementer': 'Operations Lead',
  'Sales Agent': 'Sales Agent',
  'Sales agent': 'Sales Agent',
};

export const teamSeatRoleOf = (role: string | null | undefined): TeamSeatRole | null =>
  role ? (SEAT_ALIASES[role] ?? null) : null;

export const LEARNER_ROLE_ERRORS = {
  staff: 'Staff roles are changed on Roles & Permissions.',
  noTeam: 'This person isn’t on a team.',
  agent: 'Agent comes with the Agent plan. It isn’t a team seat.',
  owner: 'The team owner’s role can’t be changed here. That would leave the team without an owner.',
  invalid: 'That role isn’t a team seat.',
  taken: (role: TeamSeatRole, name: string): string =>
    role === 'Operations Lead'
      ? `This team already has an Operations Lead (${name}).`
      : `This team already has a ${role} (${name}).`,
  sales: (cap: number): string => `This team’s plan includes ${cap} Sales Agent${cap === 1 ? '' : 's'}.`,
} as const;

export interface LearnerRoleMember {
  id: string;
  name: string;
  role: string | null;
}

export interface LearnerRoleChangeInput {
  userId: string;
  kind: string;
  teamId: string | null;
  /** `teams.owner_id`, when the team has a row. */
  ownerId: string | null;
  members: readonly LearnerRoleMember[];
  seats: number;
  role: unknown;
}

export type LearnerRoleChangeResult =
  | { ok: true; role: TeamSeatRole; changed: boolean; before: string | null; setOwnerId: string | null }
  | { ok: false; status: 'invalid' | 'refused'; error: string };

const seatOf = (role: string | null): SeatRole | null => teamSeatRoleOf(role);

const holders = (members: readonly LearnerRoleMember[], role: TeamSeatRole, except: string): LearnerRoleMember[] =>
  members.filter((m) => m.id !== except && seatOf(m.role) === role).sort((a, b) => a.id.localeCompare(b.id));

const labelOf = (m: LearnerRoleMember): string => m.name.trim() || 'someone else';

/** Sales Agent seats after the change: the plan's seats, less the owner's, less an Operations Lead when the team would still have one. */
export function salesAgentCap(seats: number, operationsLead: boolean): number {
  return Math.max(0, seats - 1 - (operationsLead ? 1 : 0));
}

/**
 * Whether this role change may be stored. Nothing is written here. `setOwnerId` is the new
 * `teams.owner_id` when the recorded owner has to move, and null when it stays.
 */
export function learnerRoleChange(input: LearnerRoleChangeInput): LearnerRoleChangeResult {
  const requested = typeof input.role === 'string' ? input.role.trim() : '';
  if (requested === 'Agent') return { ok: false, status: 'refused', error: LEARNER_ROLE_ERRORS.agent };
  const next = teamSeatRoleOf(requested);
  if (!next) return { ok: false, status: 'invalid', error: LEARNER_ROLE_ERRORS.invalid };
  if (input.kind !== 'learner') return { ok: false, status: 'refused', error: LEARNER_ROLE_ERRORS.staff };
  if (!input.teamId) return { ok: false, status: 'refused', error: LEARNER_ROLE_ERRORS.noTeam };
  const target = input.members.find((m) => m.id === input.userId);
  if (!target) return { ok: false, status: 'refused', error: LEARNER_ROLE_ERRORS.noTeam };

  const before = seatOf(target.role);
  if (before === next) return { ok: true, role: next, changed: false, before: target.role, setOwnerId: null };

  const owners = holders(input.members, 'Team Owner', input.userId);
  if (before === 'Team Owner' && next !== 'Team Owner' && owners.length === 0) {
    return { ok: false, status: 'refused', error: LEARNER_ROLE_ERRORS.owner };
  }
  if (next === 'Team Owner' && owners.length > 0) {
    return { ok: false, status: 'refused', error: LEARNER_ROLE_ERRORS.taken('Team Owner', labelOf(owners[0]!)) };
  }
  if (next === 'Operations Lead') {
    const leads = holders(input.members, 'Operations Lead', input.userId);
    if (leads.length > 0) return { ok: false, status: 'refused', error: LEARNER_ROLE_ERRORS.taken('Operations Lead', labelOf(leads[0]!)) };
  }
  if (next === 'Sales Agent') {
    const leadRemains = holders(input.members, 'Operations Lead', input.userId).length > 0;
    const cap = salesAgentCap(input.seats, leadRemains);
    const agents = holders(input.members, 'Sales Agent', input.userId);
    if (agents.length >= cap) return { ok: false, status: 'refused', error: LEARNER_ROLE_ERRORS.sales(cap) };
  }

  let setOwnerId: string | null = null;
  if (next === 'Team Owner') setOwnerId = target.id;
  else if (before === 'Team Owner') {
    const still = owners.find((o) => o.id === input.ownerId) ?? owners[0] ?? null;
    if (still && still.id !== input.ownerId) setOwnerId = still.id;
  }
  return { ok: true, role: next, changed: true, before: target.role, setOwnerId };
}
