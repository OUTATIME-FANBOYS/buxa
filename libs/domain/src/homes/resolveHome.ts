/**
 * Which home a person lands on: family, camp, teacher or volunteer. Pure: no database, no framework. The rules are the resolver
 * rules in docs/plans/portals.md, and the access levels and person roles come from ../roles/roles.ts.
 *
 * A home is a landing page and a navigation preset, never a separate login or a permission. Nothing here grants access.
 */

import { orgAccessPriority, type OrgAccess, type PersonRole } from '../roles/roles';

export type Home = 'family' | 'camp' | 'teacher' | 'volunteer';

/** The order of the homes in the plan's table. The tie-break (rule 5) picks the first qualifying home in this order. */
export const HOME_ORDER: readonly Home[] = ['camp', 'teacher', 'volunteer', 'family'];

/**
 * The volunteer home is reserved. It is off until docs/plans/portals.md decides its open questions (groups, shifts). While it is
 * off, a participant with no staff-level access has no qualifying home and lands on the camp home.
 */
export const VOLUNTEER_HOME_LIVE = false;

/** One camp the person can open: their access level there and their person roles there. */
export interface CampFacts {
  access: OrgAccess;
  personRoles: readonly PersonRole[];
}

export interface HomeFacts {
  /** Every camp the person can open. Empty for a person with no camp access. */
  camps: readonly CampFacts[];
  /** True when the person is a guardian (holds a guardian link to a child). */
  guardian: boolean;
  /** The home the person chose, if they chose one. Used only when it qualifies. */
  preferred?: Home | null;
}

const isStaffLevel = (access: OrgAccess): boolean => orgAccessPriority(access) <= orgAccessPriority('staff');

/**
 * The homes this person qualifies for, in HOME_ORDER. Each home qualifies by its own role, and holding one never removes another,
 * so a person who is a parent and also teaches (or organizes, or takes part) can switch between portals (P3):
 * - camp: staff-level access (or above) in some camp (rule 2);
 * - teacher: the instructor person role in some camp (rule 3);
 * - volunteer: the participant person role, while the volunteer home is live (rule 4);
 * - family: a guardian link (rule 1).
 * Which one a person lands on without a stored choice is the first of these in HOME_ORDER (see resolveHome), so a guardian with no
 * other role still lands on family, and an organizer who is also a parent lands on camp.
 */
export function qualifyingHomes(facts: HomeFacts, volunteerLive = VOLUNTEER_HOME_LIVE): Home[] {
  const staff = facts.camps.some(camp => isStaffLevel(camp.access));
  const hasRole = (role: PersonRole): boolean => facts.camps.some(camp => camp.personRoles.includes(role));
  const qualifies: Record<Home, boolean> = {
    camp: staff,
    teacher: hasRole('instructor'),
    volunteer: volunteerLive && hasRole('participant'),
    family: facts.guardian,
  };

  return HOME_ORDER.filter(home => qualifies[home]);
}

/**
 * The one home for this person. A stored preference wins when it is one of the qualifying homes (rule 2 and rule 5). Otherwise the
 * first qualifying home in HOME_ORDER. A person with no qualifying home gets the camp home, which is where everyone went before.
 */
export function resolveHome(facts: HomeFacts, volunteerLive = VOLUNTEER_HOME_LIVE): Home {
  const qualifying = qualifyingHomes(facts, volunteerLive);
  if (facts.preferred && qualifying.includes(facts.preferred)) {
    return facts.preferred;
  }

  return qualifying[0] ?? 'camp';
}
