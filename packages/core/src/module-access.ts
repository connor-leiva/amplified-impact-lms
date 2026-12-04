// D-279 (Learner Insights, spec § 9.1): whether a learner may record watching a video on a module now, the one rule
// `saveVideoProgress` and `POST /api/learn/watch` share. Lives outside `mutations.ts`, whose every export is a mutation.

import { isCourseWeek } from './accelerator';
import { cohortView } from './cohort-run';
import { canOpenModule } from './release';
import { isOpen } from './status';
import type { Actor } from './mutations';
import type { AIEmployee, Db } from './types';

/** A course week is open on its date, or before that for a test account's early access (D-202). */
export const moduleOpenFor = (m: AIEmployee, c: { now: number; early?: boolean }): boolean =>
  (c.early === true && isCourseWeek(m.id) && m.status !== 'draft') || isOpen(m, c.now);

/**
 * The checks `saveVideoProgress` makes before it records anything: a learner, the module as their cohort has it
 * (`cohortView`), `canOpenModule` with the plan's course access, and open (`moduleOpenFor`). False for anything else.
 */
export function mayRecordVideo(db: Db, a: Actor, moduleId: string, c: { now: number; course?: boolean; early?: boolean }): boolean {
  if (a.kind !== 'learner') return false;
  const u = db.users.find((x) => x.id === a.userId);
  const m = u && cohortView(db, u.cohortId).modules.find((x) => x.id === moduleId);
  return !!u && !!m && canOpenModule(u, m, c.course) && moduleOpenFor(m, c);
}
