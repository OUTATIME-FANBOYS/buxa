/**
 * Who may do what inside an organisation. Pure: no database, no framework, so the API and the UI share it.
 * Tenant isolation is enforced separately by row-level security; this answers "may this role do this?".
 * Rules fail closed: an unknown role, a missing context or another organisation is always a denial.
 */

import { isOrgAccess, ORG_ACCESS_KEYS, orgAccessPriority, type OrgAccess } from './roles/roles';

/** Organization access (the keys and order are in ./roles/roles.ts). There is no teacher access level: teaching is an instructor person role. */
export type Role = OrgAccess;

/** How far up the ladder a role is: viewer 0, staff 1, admin 2, owner 3. Higher may do more to people below them. */
export const rank = (r: Role): number => ORG_ACCESS_KEYS.length - 1 - orgAccessPriority(r);

/** `resource:verb`. Add actions here first; the compiler then forces a decision for each role. */
export const ACTIONS = [
  'org:read',
  'org:create',
  'org:update',
  'org:archive',
  'org:delete',
  'org:unarchive',
  'org:transfer_ownership',
  'members:read',
  'members:read_contact',
  'members:invite',
  'members:change_role',
  'members:set_options',
  'members:remove',
  'members:rename',
  'members:leave',
  'audit:read',
  'data:export',
  'data:erase',
  'people:read',
  'people:read_contact',
  'people:read_child_details',
  'people:create',
  'people:update',
  // Change the person roles of someone who can sign in (#604): it can widen what that login sees.
  'people:change_login_roles',
  'people:delete',
  'people:authorise_pickup',
  // Creating or widening what a guardian sees (docs/security.md, "Family access"). The database has its own copy of who
  // may: buxa_may_widen_family_access.
  'people:widen_family_access',
  'memberships:manage',
  'credentials:manage',
  'attendance:read',
  'attendance:record',
  'attendance:override',
  'attendance:export',
  // The class register (#501). An instructor's grant covers only its own classes, on the class day.
  'class_attendance:record',
  'events:read',
  'events:create',
  'events:update',
  'events:update_details',
  'events:delete',
  'classes:manage',
  'classes:delete_with_classes',
  'classes:publish',
  'holds:manage',
  'tasks:read',
  'tasks:create',
  'tasks:update',
  'tasks:move',
  'tasks:comment',
  'tasks:delete',
  'tasks:manage_board',
  'registration:read',
  'registration:submit',
  'registration:manage',
  'registration:confirm',
  'registration:delete',
  'waivers:manage',
  'messages:post',
] as const;
export type Action = (typeof ACTIONS)[number];

// Team access (members:read) is for admins and owners only, as docs/ROLES.md sets out: viewers and staff do not see who has access.
const VIEWER: Action[] = ['org:read', 'people:read', 'events:read', 'tasks:read', 'members:leave'];
const STAFF: Action[] = [
  ...VIEWER,
  'people:read_contact',
  // Child details (a camper's name in task text, later other child fields). Staff and above, as contact details are today. Kept separate from people:read_contact so a role can be given one without the other; see docs/assistant-privacy.md.
  'people:read_child_details',
  'people:create',
  'people:update',
  'attendance:read',
  'attendance:record',
  'class_attendance:record',
  'classes:manage',
  'events:create',
  'events:update',
  'events:delete',
  'holds:manage',
  'tasks:create',
  'tasks:update',
  'tasks:move',
  'tasks:comment',
  'registration:read',
  'registration:submit',
  'registration:confirm',
];
const ADMIN: Action[] = [
  ...STAFF,
  'members:read',
  'classes:delete_with_classes',
  'classes:publish',
  'org:create',
  'org:update',
  'org:archive',
  'org:unarchive',
  'data:export',
  'members:read_contact',
  'members:invite',
  'people:change_login_roles',
  'members:change_role',
  'members:remove',
  'members:rename',
  'members:set_options',
  'audit:read',
  'people:delete',
  'people:authorise_pickup',
  'people:widen_family_access',
  'memberships:manage',
  'credentials:manage',
  'waivers:manage',
  'messages:post',
  'attendance:override',
  'attendance:export',
  'events:create',
  'events:update',
  'events:update_details',
  'events:delete',
  'tasks:delete',
  'tasks:manage_board',
  'registration:manage',
  'registration:delete',
];
const OWNER: Action[] = [...ADMIN, 'org:delete', 'org:transfer_ownership', 'data:erase'];
/**
 * The restricted view of a viewer whose person holds the instructor role (the instructor view). It is the grant set of the retired
 * teacher level, unchanged, so a teacher-era login keeps exactly what it had. It is narrower than viewer, and it never includes a
 * staff or admin right: teaching gives no more power than this list.
 */
const INSTRUCTOR_VIEW: Action[] = [
  'org:read',
  'members:leave',
  'events:read',
  'events:update_details',
  'people:read',
  'attendance:read',
  'class_attendance:record',
];

/**
 * The volunteer view (a viewer whose person holds the participant role, #608). It sees no people, session, board or other records.
 * The only work it may hold is check-in and check-out, and only for an adult (docs/ROLES.md, Minors and volunteers).
 */
const VOLUNTEER_VIEW: Action[] = ['org:read', 'members:leave'];

/** What each organization access level may attempt. Rules below can still deny an action the role has. */
export const GRANTS: Record<Role, ReadonlySet<Action>> = {
  viewer: new Set(VIEWER),
  staff: new Set(STAFF),
  admin: new Set(ADMIN),
  owner: new Set(OWNER),
};

/**
 * Assigned-classes scope. In the instructor view (a viewer who is an instructor) these actions apply only to a class the person is
 * assigned to. The caller works out whether the class (or the person's class, or the sessions in a list) is one of theirs and passes
 * `assignedToClass: true`; without it the person is refused with `not_assigned`. Other access levels are not affected.
 */
const ASSIGNED_CLASSES_ONLY: ReadonlySet<Action> = new Set([
  'events:read',
  'events:update',
  'events:update_details',
  'people:read',
  'attendance:read',
  'attendance:record',
  'class_attendance:record',
]);

/**
 * Per-person options an admin turns on for an instructor in the instructor view (off by default). An option grants only the one action
 * it names. `instructor.check_in_out` is still inside the assigned-classes scope above. `projects.read` (read every project board) is
 * not: a full-time teacher who has it sees the boards the same way a viewer does, and a teacher without it sees only their classes.
 * Stored per person in `member_options`; the CHECK on option_key lists these names (migration 0030).
 */
export const MEMBER_OPTIONS = ['instructor.check_in_out', 'projects.read'] as const;
export type MemberOption = (typeof MEMBER_OPTIONS)[number];
export const OPTION_ACTION: Record<MemberOption, Action> = {
  'instructor.check_in_out': 'attendance:record',
  'projects.read': 'tasks:read',
};

/**
 * The scope a grant covers. `camp`: every record the action allows in the camp. `assigned_classes`: only the classes the person is
 * assigned to. Other scopes (own children, own record, desk) are added with the checks that use them.
 */
export type Scope = 'camp' | 'assigned_classes';

/** The scope of each option grant. Every option needs one: the record is exhaustive, so a new option cannot ship without a scope. */
export const GRANT_SCOPE: Record<MemberOption, Scope> = {
  'instructor.check_in_out': 'assigned_classes',
  'projects.read': 'camp',
};

/** The fields a teacher may change on a class it is assigned to. Every other class field needs classes:manage. */
export const TEACHER_CLASS_FIELDS = ['name', 'description'] as const;

export interface Actor {
  userId: string;
  orgId: string;
  role: Role;
  /** True when this user's person holds the instructor role. With viewer access that gives the instructor view (see `isInstructorView`). */
  instructor?: boolean;
  /**
   * Set when this user's person holds the participant role. With viewer access and no instructor role that gives the volunteer view
   * (see `isVolunteerView`). `no_check_in`: under 18 or archived, so no check-in or check-out.
   */
  volunteer?: 'check_in' | 'no_check_in';
  /** True for an archived camp. Such a camp is read-only: only reads and the owner's delete are allowed. */
  archived?: boolean;
  /** Options turned on for this person in this camp. Only the instructor view's options count (see `MEMBER_OPTIONS`). */
  options?: readonly MemberOption[];
}

/**
 * The instructor view: a viewer whose person is an instructor. It sees only the classes it is assigned to, and holds the grants in
 * INSTRUCTOR_VIEW. Staff and admin instructors are not in this view: they keep their staff or admin grants in full.
 */
export const isInstructorView = (actor: Pick<Actor, 'role' | 'instructor'>): boolean =>
  actor.role === 'viewer' && actor.instructor === true;

/** The volunteer view: a viewer whose person is a volunteer and not an instructor. Staff and admin volunteers keep their grants. */
export const isVolunteerView = (actor: Pick<Actor, 'role' | 'instructor' | 'volunteer'>): boolean =>
  actor.role === 'viewer' && actor.instructor !== true && actor.volunteer !== undefined;

/** What reading who is on site needs: attendance:read, or for a volunteer attendance:record, which reads nothing else. */
export const onSiteAction = (actor: Pick<Actor, 'role' | 'instructor' | 'volunteer'>): Action =>
  isVolunteerView(actor) ? 'attendance:record' : 'attendance:read';

/** The grants an actor holds: a restricted view's list for an instructor or volunteer viewer, otherwise the access level's own list. */
const INSTRUCTOR_VIEW_GRANTS: ReadonlySet<Action> = new Set(INSTRUCTOR_VIEW);
const VOLUNTEER_GRANTS: ReadonlySet<Action> = new Set(VOLUNTEER_VIEW);
const CHECK_IN_GRANTS: ReadonlySet<Action> = new Set([...VOLUNTEER_VIEW, 'attendance:record']);
export const grantsOf = (actor: Pick<Actor, 'role' | 'instructor' | 'volunteer'>): ReadonlySet<Action> => {
  if (isInstructorView(actor)) {
    return INSTRUCTOR_VIEW_GRANTS;
  }
  if (isVolunteerView(actor)) {
    return actor.volunteer === 'check_in' ? CHECK_IN_GRANTS : VOLUNTEER_GRANTS;
  }

  return GRANTS[actor.role];
};

/**
 * Whether the actor holds an action at all: through the role's grants, or in the instructor view through an option. It ignores the
 * archive, the class scope and the per-request rules, so it answers "should this be shown?". The server still checks each request.
 */
export const holdsAction = (
  actor: Pick<Actor, 'role' | 'instructor' | 'options' | 'volunteer'>,
  action: Action,
): boolean =>
  grantsOf(actor).has(action) ||
  (isInstructorView(actor) && (actor.options ?? []).some(option => OPTION_ACTION[option] === action));

/** What may still be done in an archived camp: reading it, and the owner deleting it or unarchiving it. Everything else is refused. */
const readOnlyWhileArchived = (action: Action): boolean =>
  action.endsWith(':read') ||
  action.endsWith(':read_contact') ||
  action === 'attendance:export' ||
  action === 'org:delete' ||
  action === 'org:unarchive';

/** Context for the action. Member actions need `target`; role changes and invites need `newRole`. */
export interface Resource {
  orgId?: string;
  target?: { userId: string; role: Role; instructor?: boolean };
  newRole?: Role;
  /** Owners in the org right now, including the actor if they are one. */
  ownerCount?: number;
  /** Teachers only: true when the class (or the person's or the list's class) is one the teacher is assigned to. */
  assignedToClass?: boolean;
  /** members:set_options only: the option being set on the target. */
  option?: MemberOption;
}

export type Reason =
  | 'not_assigned'
  | 'role_not_allowed'
  | 'other_org'
  | 'missing_context'
  | 'not_above_target'
  | 'cannot_grant_above_self'
  | 'self_change'
  | 'last_owner'
  | 'unknown_role'
  | 'archived_camp'
  | 'option_not_for_role';
export type Decision = { allow: true } | { allow: false; reason: Reason };
const ok: Decision = { allow: true };
const no = (reason: Reason): Decision => ({ allow: false, reason });

export function authorize(actor: Actor, action: Action, res: Resource = {}): Decision {
  if (!isOrgAccess(actor.role)) {
    return no('unknown_role');
  }
  if (res.orgId !== undefined && res.orgId !== actor.orgId) {
    return no('other_org');
  }
  if (actor.archived && !readOnlyWhileArchived(action)) {
    return no('archived_camp');
  }
  // An option adds exactly the action it names, and only in the instructor view. It never widens any other access level.
  const teaching = isInstructorView(actor);
  const optionScopes = teaching
    ? (actor.options ?? []).filter(o => OPTION_ACTION[o] === action).map(o => GRANT_SCOPE[o])
    : [];
  if (!grantsOf(actor).has(action) && optionScopes.length === 0) {
    return no('role_not_allowed');
  }
  // The action is limited to assigned classes by the instructor view itself, or by a grant whose scope is assigned classes.
  const assignedOnly = teaching && (ASSIGNED_CLASSES_ONLY.has(action) || optionScopes.includes('assigned_classes'));
  if (assignedOnly && res.assignedToClass !== true) {
    return no('not_assigned');
  }

  const mine = rank(actor.role);
  // An owner may manage anyone; anyone else only people strictly below them.
  const above = (target: Role) => actor.role === 'owner' || mine > rank(target);

  switch (action) {
    case 'members:invite': {
      if (!res.newRole) {
        return no('missing_context');
      }

      return rank(res.newRole) <= mine ? ok : no('cannot_grant_above_self');
    }
    case 'members:change_role': {
      if (!res.target || !res.newRole) {
        return no('missing_context');
      }
      if (res.target.userId === actor.userId) {
        return no('self_change');
      }
      if (!above(res.target.role)) {
        return no('not_above_target');
      }

      return rank(res.newRole) <= mine ? ok : no('cannot_grant_above_self');
    }
    case 'members:remove': {
      if (!res.target) {
        return no('missing_context');
      }
      if (res.target.userId === actor.userId) {
        return no('self_change');
      } // leaving uses members:leave

      return above(res.target.role) ? ok : no('not_above_target');
    }
    case 'members:rename': {
      if (!res.target) {
        return no('missing_context');
      }
      if (res.target.userId === actor.userId) {
        return no('self_change');
      } // your own name is saved from your profile

      return above(res.target.role) ? ok : no('not_above_target');
    }
    case 'members:set_options': {
      if (!res.target || !res.option) {
        return no('missing_context');
      }
      if (res.target.userId === actor.userId) {
        return no('self_change');
      }
      if (res.target.role !== 'viewer' || res.target.instructor !== true) {
        return no('option_not_for_role');
      }

      return above(res.target.role) ? ok : no('not_above_target');
    }
    case 'members:leave': {
      if (actor.role !== 'owner') {
        return ok;
      }
      if (res.ownerCount === undefined) {
        return no('missing_context');
      }

      return res.ownerCount > 1 ? ok : no('last_owner');
    }
    case 'org:transfer_ownership': {
      if (!res.target) {
        return no('missing_context');
      }

      return res.target.userId === actor.userId ? no('self_change') : ok;
    }
    default:
      return ok;
  }
}

export const can = (actor: Actor, action: Action, res?: Resource): boolean => authorize(actor, action, res).allow;

/**
 * Who may start a camp (`org:create`: owners and admins). The one exception is first-run setup: a signed-in person with no camp yet
 * may create their first. Pure, so the switcher, the page and the action all decide the same way.
 * `who` is null when signed out; otherwise `camp` is the role the person holds in the camp they are working in, or null if they hold none.
 * `hasAnyCamp` is whether the person belongs to any camp, archived ones included.
 * Archive does not matter here: starting a new camp writes nothing to the current one.
 */
export const canCreateCamp = (
  who: { camp: Pick<Actor, 'role' | 'instructor' | 'volunteer'> | null } | null,
  hasAnyCamp: boolean,
): boolean => {
  if (who === null) {
    return false;
  }
  if (!hasAnyCamp) {
    return true;
  }

  return who.camp !== null && isOrgAccess(who.camp.role) && holdsAction(who.camp, 'org:create');
};
