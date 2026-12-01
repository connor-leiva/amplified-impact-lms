// Staff change a learner's team role from the person page. The rule is `@ai/core`'s
// `learnerRoleChange` (one Team Owner, one Operations Lead, the Sales Agent cap). This file only
// loads the team under a lock, writes the role, and audits the change in that same transaction.
//
// A refusal the rule explains (the seat is taken, the only owner, Agent) is one `denied` row.
// A role that is not a team seat is a bad request and writes nothing. A missing user is a 404,
// as the password reset's missing user is.

import { and, asc, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { learnerRoleChange } from '@ai/core';
import type { TeamSeatRole } from '@ai/core';
import type { Database } from '../db/client';
import { teams, users } from '../db/schema';
import { audit } from './audit';
import type { AuditActor } from './audit';

export type LearnerRoleWrite =
  | { status: 200; body: { ok: true; role: TeamSeatRole; changed: boolean } }
  | { status: 400; error: string }
  | { status: 404 }
  | { status: 409; error: string };

export async function changeLearnerRole(
  db: Database,
  req: FastifyRequest,
  input: { userId: string; role: unknown; actor: Extract<AuditActor, { source: 'staff' }> },
): Promise<LearnerRoleWrite> {
  return db.transaction(async (tx) => {
    const [peek] = await tx
      .select({ id: users.id, kind: users.kind, teamId: users.teamId })
      .from(users)
      .where(eq(users.id, input.userId))
      .limit(1);
    if (!peek) return { status: 404 };

    const teamId = peek.kind === 'learner' ? peek.teamId : null;
    const [team] = teamId
      ? await tx.select({ id: teams.id, seats: teams.seats, ownerId: teams.ownerId }).from(teams).where(eq(teams.id, teamId)).for('update').limit(1)
      : [];
    const mates = team
      ? await tx
          .select({ id: users.id, name: users.name, role: users.role })
          .from(users)
          .where(and(eq(users.teamId, team.id), eq(users.kind, 'learner')))
          .orderBy(asc(users.id))
          .for('update')
      : await tx
          .select({ id: users.id, name: users.name, role: users.role })
          .from(users)
          .where(eq(users.id, peek.id))
          .for('update')
          .limit(1);
    const target = mates.find((m) => m.id === peek.id);
    if (!target) return { status: 404 };

    const decision = learnerRoleChange({
      userId: target.id,
      kind: peek.kind,
      teamId: team?.id ?? null,
      ownerId: team?.ownerId ?? null,
      members: mates.map((m) => ({ id: m.id, name: m.name, role: m.role })),
      seats: team?.seats ?? 0,
      role: input.role,
    });
    const actor = input.actor;
    const auditTarget = { type: 'user', id: target.id, label: target.name };
    if (!decision.ok) {
      if (decision.status === 'invalid') return { status: 400, error: decision.error };
      await audit(
        req,
        {
          action: 'user.role_change',
          outcome: 'denied',
          actor,
          target: auditTarget,
          before: { role: target.role },
          after: { role: typeof input.role === 'string' ? input.role : null, teamId: team?.id ?? null },
        },
        tx,
      );
      return { status: 409, error: decision.error };
    }
    if (decision.changed) {
      await tx.update(users).set({ role: decision.role }).where(eq(users.id, target.id));
      if (decision.setOwnerId && team) await tx.update(teams).set({ ownerId: decision.setOwnerId }).where(eq(teams.id, team.id));
      await audit(
        req,
        {
          action: 'user.role_change',
          outcome: 'ok',
          actor,
          target: auditTarget,
          before: { role: decision.before },
          after: { role: decision.role, teamId: team?.id ?? null, ...(decision.setOwnerId ? { ownerId: decision.setOwnerId } : {}) },
        },
        tx,
      );
    }
    return { status: 200, body: { ok: true, role: decision.role, changed: decision.changed } };
  });
}
