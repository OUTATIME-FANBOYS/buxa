import { checkAge, type AgeRange } from '../classes/ageRange';
import type { LocalDate } from '../people/localDate';
import type { PersonRole } from '../roles/roles';
import type { AssignRole } from './assignment';
import { STAFF_ROLES } from './refusals';

/**
 * The role a person is placed as, from the roles on their record. A camper is placed as a camper (a camper who is also a
 * participant too). Otherwise a staff role places them as staff (a guardian who is also an instructor). A participant or a guardian
 * alone cannot be placed: null.
 */
export function placementRoleFor(roles: readonly PersonRole[]): AssignRole | null {
  if (roles.includes('camper')) {
    return 'camper';
  }
  if (roles.some(role => (STAFF_ROLES as readonly PersonRole[]).includes(role))) {
    return 'staff';
  }

  return null;
}

/**
 * Whether a camper's age fits a group's range on the session's first day, by the same check the placement rule runs. A group with
 * no range takes anyone; a group with a range cannot take a camper with no date of birth.
 */
export function ageFits(range: AgeRange | null, dateOfBirth: LocalDate | null, startsOn: LocalDate): boolean {
  if (range === null) {
    return true;
  }
  if (dateOfBirth === null) {
    return false;
  }

  return checkAge(dateOfBirth, startsOn, range).ok;
}
