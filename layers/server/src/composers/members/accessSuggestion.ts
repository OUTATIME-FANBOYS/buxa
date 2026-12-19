import type { Member } from '@buxa/contracts';
import { accessBelowRoles, can, impliedAccess, isPersonRole, type Actor, type OrgAccess } from '@buxa/domain';

/** An offer to raise someone's access to what their roles call for. Shown to the person who may grant it; nothing is changed by it. */
export interface AccessSuggestion {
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
  if (!accessBelowRoles(member.role, roles)) {
    return null;
  }
  const to = impliedAccess(roles);
  const allowed = can(actor, 'members:change_role', {
    orgId: actor.orgId,
    target: { userId: member.id, role: member.role },
    newRole: to,
  });

  return allowed ? { userId: member.id, name: member.name, from: member.role, to } : null;
}
