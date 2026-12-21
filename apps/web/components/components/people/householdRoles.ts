import { CAMP_ROLE_LABELS } from '@buxa/domain';
import type { HouseholdMember } from '@buxa/contracts';
import type { RoleTone } from '@buxa/shared';

/**
 * The colour of a member's household tag: a camper is the Child (camper tone), and every other member is a family member (the
 * guardian tone, pink), so a parent and a child read apart at a glance.
 */
export function householdRoleTone(member: Pick<HouseholdMember, 'roles'>): RoleTone {
  return member.roles.includes('camper') ? 'role-camper' : 'role-guardian';
}

/**
 * A member's place in a household, as the words the Responsibility choice uses: a camper is the Child; a guardian is "Guardian, no
 * pick-up" or "Guardian, can collect the child"; an adult who is not a guardian is "Parent, not a guardian". Viewers get no guardian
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
    return 'Parent, not a guardian';
  }

  return member.roles.map(role => CAMP_ROLE_LABELS[role]).join(', ') || 'Member';
}
