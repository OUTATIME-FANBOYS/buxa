/**
 * The portals a person can use, from what is known about them. Pure, like resolveHome: it asks the same rules (qualifyingHomes) with
 * one camp's facts, so Team access and the profile menu always agree.
 */

import type { OrgAccess, PersonRole } from '../roles/roles';
import { qualifyingHomes, type Home } from './resolveHome';

/** The short name of each portal, as Team access lists them. The profile menu adds "portal" ("Switch to Family portal"). */
export const HOME_NAME: Record<Home, string> = {
  family: 'Family',
  teacher: 'Instructor',
  camp: 'Camp',
  volunteer: 'Participant',
};

/**
 * Every portal one person can use in one camp, in the usual order (camp, instructor, participant, family). `familyOpen` is the
 * family portal's own rule (familyGaps): holding the Parent or guardian role does not open it.
 */
export function portalsOf(access: OrgAccess, personRoles: readonly PersonRole[], familyOpen: boolean): Home[] {
  return qualifyingHomes({ camps: [{ access, personRoles }], guardian: familyOpen });
}
