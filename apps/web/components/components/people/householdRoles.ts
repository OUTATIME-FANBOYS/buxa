import { CAMP_ROLE_LABELS } from '@buxa/domain';
import type { Household, HouseholdMember } from '@buxa/contracts';
import type { RoleTone } from '@buxa/shared';

export const isChild = (member: Pick<HouseholdMember, 'roles'>): boolean => member.roles.includes('camper');

/** A guardian who may not collect the child. Viewers get no flags, so nothing is restricted for them. */
export function hasPickupRestriction(household: Household): boolean {
  return household.members.some(member => !isChild(member) && member.isGuardian === true && member.canPickup === false);
}

/** The search matches the family's name or any member's full name, ignoring case. */
export function matchesHousehold(household: Household, search: string): boolean {
  const needle = search.trim().toLowerCase();

  return (
    needle === '' ||
    household.name.toLowerCase().includes(needle) ||
    household.members.some(member => `${member.givenName} ${member.familyName}`.toLowerCase().includes(needle))
  );
}

/**
 * The colour of a member's household tag: a camper is the Child (camper tone), and every other member is a family member (the
 * guardian tone, pink), so a parent and a child read apart at a glance.
 */
export function householdRoleTone(member: Pick<HouseholdMember, 'roles'>): RoleTone {
  return member.roles.includes('camper') ? 'role-camper' : 'role-guardian';
}

/**
 * A member's place in a household, as the words the Responsibility choice uses: a camper is the Child; a guardian is "Guardian, no
 * pick-up" or "Guardian, can collect the child"; an adult who is not a guardian is "Parent". Viewers get no guardian
 * flag, so they see the camp role instead. The free-text relationship (Son, Mother) is shown beside the name, not in this tag.
 */
export function householdRoleLabel(member: Pick<HouseholdMember, 'roles' | 'isGuardian' | 'canPickup'>): string {
  if (member.roles.includes('camper')) {
    return 'Child';
  }
  if (member.isGuardian === true) {
    return member.canPickup === true ? 'Guardian, can collect the child' : 'Guardian, no pick-up';
  }
  if (member.isGuardian === false) {
    return 'Parent';
  }

  return member.roles.map(role => CAMP_ROLE_LABELS[role]).join(', ') || 'Member';
}
