/**
 * Project membership (docs/phases/05-staff-board.md, decisions 5 and 6). A project is a board: private by default, visible to the people
 * its creator picked, and to admins. An owner is a participant like staff: an owner sees and writes to a project only as a member.
 * Pure: no database, no framework. The database mirrors the visibility rule in can_see_project (migration 0007); the contract tests
 * keep the two in step.
 *
 * A member is a camp member, identified by their user id (see migration 0006 on why it is called person_id).
 */

import { grantsOf, type Actor } from '../permissions';
import { isOrgAccess } from '../roles/roles';

export const PROJECT_MEMBER_ROLES = ['creator', 'member'] as const;
export type ProjectMemberRole = (typeof PROJECT_MEMBER_ROLES)[number];

export interface ProjectMember {
  personId: string;
  role: ProjectMemberRole;
}

export type MembershipRefusal = 'not_a_member' | 'already_a_member' | 'creator_always_member' | 'last_member';
export type MembershipDecision = { allow: true } | { allow: false; reason: MembershipRefusal };

const ok: MembershipDecision = { allow: true };
const no = (reason: MembershipRefusal): MembershipDecision => ({ allow: false, reason });

const grantsFor = (actor: Pick<Actor, 'role' | 'instructor'>): ReadonlySet<string> =>
  isOrgAccess(actor.role) ? grantsOf(actor) : new Set<string>();

/**
 * Who may add or remove project members: the board permission (tasks:manage_board), which admin and owner hold. Staff and viewers may
 * not, even on a project they belong to. A person in the teaching view has no board permission either.
 */
export const canManageProjectMembers = (actor: Pick<Actor, 'role' | 'instructor'>): boolean =>
  grantsFor(actor).has('tasks:manage_board');

/**
 * Who may see a project: an admin sees every project in the camp. Everyone else, owners included, sees a project only as a member of
 * it. Staff, viewers and instructors in the teaching view see only the projects they are members of. An unknown role sees nothing.
 */
export const canSeeProject = (actor: Pick<Actor, 'role' | 'instructor'>, isMember: boolean): boolean =>
  isOrgAccess(actor.role) && (actor.role === 'admin' || isMember);

/**
 * The members a new project starts with: its creator, always, then the people picked (each once, and the creator is not listed
 * twice). The creator is locked into the picker, so a creator missing from `pickedIds` is still added.
 */
export function initialProjectMembers(creatorId: string, pickedIds: readonly string[]): ProjectMember[] {
  const others = [...new Set(pickedIds)].filter(id => id !== creatorId);

  return [{ personId: creatorId, role: 'creator' }, ...others.map(personId => ({ personId, role: 'member' as const }))];
}

/** A person may be added once. Adding someone who is already a member is refused, so the list never holds a duplicate. */
export function canAddProjectMember(members: readonly ProjectMember[], personId: string): MembershipDecision {
  return members.some(m => m.personId === personId) ? no('already_a_member') : ok;
}

/**
 * A member may be removed unless they are the creator (the creator is always a member) or the last member left (a project with no
 * members is seen by no one but admins and owners, and is refused so that cannot happen by accident).
 */
export function canRemoveProjectMember(members: readonly ProjectMember[], personId: string): MembershipDecision {
  const target = members.find(m => m.personId === personId);
  if (!target) {
    return no('not_a_member');
  }
  if (target.role === 'creator') {
    return no('creator_always_member');
  }
  if (members.length <= 1) {
    return no('last_member');
  }

  return ok;
}
