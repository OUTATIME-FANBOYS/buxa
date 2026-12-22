import type { Member } from '@buxa/contracts';
import {
  accessAboveRoles,
  accessBelowRoles,
  can,
  impliedAccess,
  isPersonRole,
  type Actor,
  type OrgAccess,
} from '@buxa/domain';

/**
 * An offer to bring someone's access in line with their roles: raise it when it is weaker than the roles call for, lower it when it is
 * stronger (an Admin whose Admin role was removed). Shown to the person who may make the change; nothing is changed by it.
 */
export interface AccessSuggestion {
  direction: 'raise' | 'lower';
  /** The login to change (the id changeMemberRole takes). */
  userId: string;
  name: string;
  from: OrgAccess;
  to: OrgAccess;
}

/**
 * The access to offer for one person after their roles changed, or null when there is nothing to offer. Pure, so the rule is tested
 * without a database. Offered only when:
 * - the person has a login in this camp, and the access is weaker than their roles call for (never offers to lower access);
 * - the actor may make exactly that change: the same members:change_role rule the Access menu uses, so nobody changes their own
 *   access, nobody changes someone at or above their own level, and only an owner makes an owner.
 * Everyone else (staff, viewers, an admin asked about an Organizer) gets null and simply saves the roles.
 */
export function accessSuggestionFor(
  actor: Actor,
  members: readonly Member[],
  personId: string,
): AccessSuggestion | null {
  const member = members.find(m => m.personId === personId);
  if (!member) {
    return null;
  }
  const roles = member.personRoles.filter(isPersonRole);
  const raise = accessBelowRoles(member.role, roles);
  const lower = accessAboveRoles(member.role, roles);
  if (!raise && !lower) {
    return null;
  }
  if (lower && member.role === 'owner' && members.filter(m => m.role === 'owner').length < 2) {
    return null;
  }
  const to = impliedAccess(roles);
  const allowed = can(actor, 'members:change_role', {
    orgId: actor.orgId,
    target: { userId: member.id, role: member.role },
    newRole: to,
  });

  return allowed
    ? { direction: raise ? 'raise' : 'lower', userId: member.id, name: member.name, from: member.role, to }
    : null;
}
