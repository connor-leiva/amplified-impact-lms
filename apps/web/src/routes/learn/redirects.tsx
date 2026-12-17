// Where the first learner portal's addresses go for a learner with the course, with the learner portal's
// flag on (D-182). The learner portal at /learn does for them what the dashboard, the AI Employee pages,
// Sessions, the course pages and the first Skill Library did, so each old address sends them to the new
// page that does the same job. Emails already sent, reminders, bookmarks, www's links and the seed's own
// words keep landing somewhere real. A learner without the course, staff and a signed-out visitor never
// come here: they keep the first portal (`audience.ts`, `gates/`), and with the flag off nobody does.
//
//   /                          /learn
//   /sessions                  /learn/schedule
//   /employees/:id             /learn/week/:n for a course week's module (`accelerator-week-N`), else that
//                              AI Employee's own page, /learn/employees/:id (D-186)
//   /team                      /learn/team (the Team Hub, D-182)
//   /vault                     /learn/vault (the Resource Vault, D-182)
//   /team-tier                 /learn?plan=team, Home with the Team Plan window open (D-187)
//   /course                    /learn
//   /course/:week              /learn/week/:n (`/course/week-3` is Week 3), else /learn
//   /skill-library             /learn/skills
//   /skill-library/:slug       /learn/skills/:slug
//   anything else a learner    /learn
//   with the course meets in
//   the old shell
//
// Each keeps the address's query and fragment (`?as=`, `?now=` and `?preview=` among them). PURE, apart
// from the three small route components at the end, and none of it reads data: R-5 Phase 4 (D-261) hands
// `learnerPathFor` the learner's snapshot modules, the weeks of their cohort, which say which week a module is there
// (`viewWeekOf`).

import { Navigate, useLocation, useParams } from 'react-router';
import { viewWeekOf } from '@ai/core/cohort-learner';
import { isJoinCode } from '@ai/core/join-link';
import type { AIEmployee } from '@ai/core';
import { weekFromParam } from '../course/Course.vm';
import { learnEmployee, learnHome, learnSchedule, learnSkill, learnSkills, learnTeam, learnVault, learnWeek } from './routes';
import { teamPlanHref } from './TeamPlan.vm';

/** The snapshot's modules a redirect reads: the viewer's cohort's weeks (D-254), none of their words. */
type ViewModules = readonly Pick<AIEmployee, 'id' | 'status'>[];

/**
 * A course week's page, from its module's id, or null for any other id. R-5 Phase 4 (D-261): the week the
 * learner's cohort numbers it (`viewWeekOf`, from their snapshot's course weeks: `accelerator-week-3` is Week 3
 * when no modules are given, as before); a week their cohort doesn't take is no page of theirs. By the snapshot
 * alone, not the course: the week's page itself says whether it is open, locked or not theirs.
 */
export function weekOfModule(moduleId: string, modules: ViewModules = []): string | null {
  const week = viewWeekOf(modules, moduleId);
  return week === null ? null : learnWeek(week);
}

const EMPLOYEE = /^\/employees\/([^/]+)\/?$/;

/**
 * Where a learner goes from an address of the first portal's shell (`/`, `/sessions`, `/employees/:id`,
 * `/team`, `/vault`, `/team-tier`, or anything else it used to catch). Staff never come here: the admin
 * shell keeps them.
 */
export function learnerPathFor(pathname: string, modules: ViewModules = []): string {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (p === '/sessions') return learnSchedule();
  const join = /^\/j\/([^/]+)$/.exec(p);
  if (join && isJoinCode(join[1]!.toLowerCase())) return `/learn/j/${join[1]!.toLowerCase()}`;
  if (p === '/team') return learnTeam();
  if (p === '/vault') return learnVault();
  if (p === '/team-tier') return teamPlanHref();
  const emp = EMPLOYEE.exec(p);
  if (emp) {
    const id = decoded(emp[1]!);
    if (id === null) return learnHome();
    // A course week's page; a week id that is no week, Home; any other AI Employee, its own page (D-186),
    // which sends an id it doesn't know Home too.
    return weekOfModule(id, modules) ?? (id.startsWith('accelerator-week-') ? learnHome() : learnEmployee(id));
  }
  return learnHome();
}

const decoded = (s: string): string | null => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};

/** `to` with the address's own query and fragment added, one query string even when `to` has its own. */
export function withQuery(to: string, search: string, hash: string): string {
  const extra = search.replace(/^\?/, '');
  if (!extra) return `${to}${hash}`;
  return `${to}${to.includes('?') ? '&' : '?'}${extra}${hash}`;
}

/** `/course` and `/course/:week`: the week's page for `week-N`, else Home. */
export const coursePathFor = (week: string | undefined): string => {
  const n = weekFromParam(week);
  return n === null ? learnHome() : learnWeek(n);
};

/** `/skill-library` and `/skill-library/:slug`: the Skill Library, or the skill's page (the same slug). */
export const libraryPathFor = (slug: string | undefined): string => (slug ? learnSkill(slug) : learnSkills());

/** A redirect that keeps the address's query and fragment. */
function Keep({ to }: { to: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={withQuery(to, search, hash)} replace />;
}

/** The route element for `/course` and `/course/:week`. */
export function CourseRedirect() {
  const { week } = useParams();
  return <Keep to={coursePathFor(week)} />;
}

/** The route element for `/skill-library` and `/skill-library/:slug`. */
export function LibraryRedirect() {
  const { slug } = useParams();
  return <Keep to={libraryPathFor(slug)} />;
}

/** A learner in the first portal's shell, sent on (`learnerPathFor`), with their cohort's weeks (R-5 Phase 4, D-261). */
export function LearnerRedirect({ modules = [] }: { modules?: ViewModules }) {
  const { pathname } = useLocation();
  return <Keep to={learnerPathFor(pathname, modules)} />;
}
