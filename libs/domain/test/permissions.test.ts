import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  GRANTS,
  OPTION_ACTION,
  ORG_ACCESS_KEYS,
  authorize,
  can,
  rank,
  type Action,
  type Actor,
  type Role,
} from '../src';

// ORG_ACCESS_KEYS is highest first (owner, admin, staff, viewer). The matrix columns below read lowest first, so flip the order.
const ROLES: readonly Role[] = [...ORG_ACCESS_KEYS].reverse();
const ORG = 'org-1';
const as = (role: Role, userId = 'me'): Actor => ({ userId, orgId: ORG, role });

// The matrix, written out so a reviewer can read it. Y = allowed, . = denied.
//                          viewer staff admin owner
const MATRIX: Record<Action, string> = {
  'org:read': 'YYYY',
  'org:create': '..YY',
  'org:update': '..YY',
  'org:archive': '..YY',
  'org:delete': '...Y',
  'org:unarchive': '..YY',
  'org:transfer_ownership': '...Y',
  'members:read': '..YY',
  'members:read_contact': '..YY',
  'members:invite': '..YY',
  'members:change_role': '..YY',
  'members:set_options': '..YY',
  'members:remove': '..YY',
  'members:rename': '..YY',
  'members:leave': 'YYYY',
  'audit:read': '..YY',
  'data:export': '..YY',
  'data:erase': '...Y',
  'people:read': 'YYYY',
  'people:read_contact': '.YYY',
  'people:read_child_details': '.YYY',
  'people:create': '.YYY',
  'people:update': '.YYY',
  'people:delete': '..YY',
  'people:authorise_pickup': '..YY',
  'people:widen_family_access': '..YY',
  'people:change_login_roles': '..YY',
  'memberships:manage': '..YY',
  'credentials:manage': '..YY',
  'attendance:read': '.YYY',
  'attendance:record': '.YYY',
  'attendance:override': '..YY',
  'attendance:export': '..YY',
  'class_attendance:record': '.YYY',
  'events:read': 'YYYY',
  'events:create': '.YYY',
  'events:update': '.YYY',
  'events:update_details': '..YY',
  'events:delete': '.YYY',
  'classes:manage': '.YYY',
  'classes:delete_with_classes': '..YY',
  'classes:publish': '..YY',
  'tasks:read': 'YYYY',
  'tasks:create': '.YYY',
  'tasks:update': '.YYY',
  'tasks:move': '.YYY',
  'tasks:comment': '.YYY',
  'tasks:delete': '..YY',
  'tasks:manage_board': '..YY',
  'holds:manage': '.YYY',
  'registration:read': '.YYY',
  'registration:submit': '.YYY',
  'registration:manage': '..YY',
  'registration:confirm': '.YYY',
  'registration:delete': '..YY',
  'waivers:manage': '..YY',
  'messages:post': '..YY',
};

describe('role grants', () => {
  it('the table covers every action and nothing else', () => {
    expect(Object.keys(MATRIX).sort()).toEqual([...ACTIONS].sort());
  });

  for (const action of ACTIONS) {
    it(`${action}`, () => {
      const got = ROLES.map(r => (GRANTS[r].has(action) ? 'Y' : '.')).join('');
      expect(got).toBe(MATRIX[action]);
    });
  }

  it('a higher role never has fewer grants than a lower one (the ladder; teacher is outside it)', () => {
    // Lowest first: each role's grants are a subset of the next role up.
    const ladder = ROLES;
    for (let i = 1; i < ladder.length; i++) {
      for (const a of GRANTS[ladder[i - 1]]) {
        expect(GRANTS[ladder[i]].has(a)).toBe(true);
      }
    }
  });
});

/** A viewer whose person is an instructor: the instructor view. */
const teaching = (options?: Actor['options']): Actor => ({
  userId: 'me',
  orgId: ORG,
  role: 'viewer',
  instructor: true,
  options,
});

describe('instructor view: assigned classes only', () => {
  const scoped: Action[] = [
    'events:read',
    'events:update_details',
    'people:read',
    'attendance:read',
    'class_attendance:record',
  ];

  it('is refused the scoped actions unless the class is one it is assigned to', () => {
    for (const a of scoped) {
      expect(authorize(teaching(), a, { orgId: ORG })).toEqual({ allow: false, reason: 'not_assigned' });
      expect(authorize(teaching(), a, { orgId: ORG, assignedToClass: false })).toEqual({
        allow: false,
        reason: 'not_assigned',
      });
      expect(authorize(teaching(), a, { orgId: ORG, assignedToClass: true })).toEqual({ allow: true });
    }
  });

  it('is allowed on its own classes, and the scope does not change any other role', () => {
    expect(can(teaching(), 'attendance:read', { orgId: ORG, assignedToClass: true })).toBe(true);
    // Check-in is off for a teacher by default; an admin turns it on per person (not part of the role).
    expect(authorize(teaching(), 'attendance:record', { orgId: ORG, assignedToClass: true })).toEqual({
      allow: false,
      reason: 'role_not_allowed',
    });
    expect(can(as('viewer'), 'attendance:read')).toBe(false);
    expect(can(as('staff'), 'attendance:record')).toBe(true);
    expect(can(as('staff'), 'people:read')).toBe(true);
  });

  it('is refused contact details, edits, team, admin and money rights even in its own classes', () => {
    const own = { orgId: ORG, assignedToClass: true };
    const denied: Action[] = [
      'people:read_contact',
      'people:create',
      'people:update',
      'people:delete',
      'classes:manage',
      'events:create',
      'events:delete',
      'attendance:override',
      'attendance:export',
      'members:read',
      'members:read_contact',
      'members:invite',
      'members:change_role',
      'members:remove',
      'audit:read',
      'org:update',
      'org:delete',
      'tasks:read',
      'tasks:create',
    ];
    for (const a of denied) {
      expect(can(teaching(), a, own), a).toBe(false);
    }
  });

  it('is refused events:update (the whole class) and may change only the class details', () => {
    expect(authorize(teaching(), 'events:update', { orgId: ORG, assignedToClass: true })).toEqual({
      allow: false,
      reason: 'role_not_allowed',
    });
    expect(can(teaching(), 'events:update_details', { orgId: ORG, assignedToClass: true })).toBe(true);
    expect(can(teaching(), 'events:update_details', { orgId: ORG })).toBe(false);
  });

  it('is refused in another organisation even when assigned', () => {
    expect(authorize(teaching(), 'attendance:read', { orgId: 'org-2', assignedToClass: true })).toEqual({
      allow: false,
      reason: 'other_org',
    });
  });
});

describe('the class register', () => {
  it('is refused to a volunteer, with or without check-in, and in an archived camp', () => {
    for (const volunteer of ['check_in', 'no_check_in'] as const) {
      expect(can({ ...as('viewer'), volunteer }, 'class_attendance:record', { assignedToClass: true })).toBe(false);
    }
    expect(can({ ...as('owner'), archived: true }, 'class_attendance:record')).toBe(false);
  });
});

describe('fail closed', () => {
  it('denies every action for another organisation', () => {
    for (const r of ROLES) {
      for (const a of ACTIONS) {
        expect(authorize(as(r), a, { orgId: 'org-2' })).toEqual({ allow: false, reason: 'other_org' });
      }
    }
  });
  it('denies an unknown role', () => {
    expect(authorize({ userId: 'x', orgId: ORG, role: 'god' as Role }, 'org:read')).toEqual({
      allow: false,
      reason: 'unknown_role',
    });
  });
  it('denies member actions when context is missing', () => {
    expect(authorize(as('owner'), 'members:invite')).toEqual({ allow: false, reason: 'missing_context' });
    expect(authorize(as('owner'), 'members:change_role', { newRole: 'staff' })).toEqual({
      allow: false,
      reason: 'missing_context',
    });
    expect(authorize(as('owner'), 'members:remove')).toEqual({ allow: false, reason: 'missing_context' });
    expect(authorize(as('owner'), 'members:leave')).toEqual({ allow: false, reason: 'missing_context' });
    expect(authorize(as('owner'), 'org:transfer_ownership')).toEqual({ allow: false, reason: 'missing_context' });
  });
  it('a role the grant table denies cannot be rescued by context', () => {
    expect(can(as('viewer'), 'members:invite', { newRole: 'viewer' })).toBe(false);
    expect(can(teaching(), 'members:invite', { newRole: 'viewer' })).toBe(false);
    expect(can(as('viewer'), 'members:remove', { target: { userId: 'u', role: 'viewer' } })).toBe(false);
  });
});

describe('inviting', () => {
  it('cannot invite above your own role', () => {
    expect(authorize(as('admin'), 'members:invite', { newRole: 'owner' })).toEqual({
      allow: false,
      reason: 'cannot_grant_above_self',
    });
    expect(can(as('admin'), 'members:invite', { newRole: 'admin' })).toBe(true);
    expect(can(as('owner'), 'members:invite', { newRole: 'owner' })).toBe(true);
  });
});

describe('changing roles and removing people', () => {
  const t = (role: Role, userId = 'them') => ({ userId, role });

  it('nobody changes their own role', () => {
    for (const r of ['admin', 'owner'] as Role[]) {
      expect(authorize(as(r), 'members:change_role', { target: t(r, 'me'), newRole: 'viewer' })).toEqual({
        allow: false,
        reason: 'self_change',
      });
    }
  });
  it('admins manage only people below them', () => {
    expect(can(as('admin'), 'members:change_role', { target: t('staff'), newRole: 'admin' })).toBe(true);
    expect(authorize(as('admin'), 'members:change_role', { target: t('admin'), newRole: 'viewer' })).toEqual({
      allow: false,
      reason: 'not_above_target',
    });
    expect(authorize(as('admin'), 'members:change_role', { target: t('owner'), newRole: 'viewer' })).toEqual({
      allow: false,
      reason: 'not_above_target',
    });
    expect(authorize(as('admin'), 'members:remove', { target: t('admin') })).toEqual({
      allow: false,
      reason: 'not_above_target',
    });
    expect(can(as('admin'), 'members:remove', { target: t('staff') })).toBe(true);
  });
  it('admins cannot promote anyone to owner', () => {
    expect(authorize(as('admin'), 'members:change_role', { target: t('staff'), newRole: 'owner' })).toEqual({
      allow: false,
      reason: 'cannot_grant_above_self',
    });
  });
  it('owners can manage other owners', () => {
    expect(can(as('owner'), 'members:change_role', { target: t('owner'), newRole: 'admin' })).toBe(true);
    expect(can(as('owner'), 'members:remove', { target: t('owner') })).toBe(true);
  });
  it('removing yourself goes through leave, not remove', () => {
    expect(authorize(as('owner'), 'members:remove', { target: { userId: 'me', role: 'owner' } })).toEqual({
      allow: false,
      reason: 'self_change',
    });
  });
});

describe('leaving', () => {
  it('anyone below owner can leave', () => {
    for (const r of ['viewer', 'staff', 'admin'] as Role[]) {
      expect(can(as(r), 'members:leave')).toBe(true);
    }
  });
  it('the last owner cannot leave', () => {
    expect(authorize(as('owner'), 'members:leave', { ownerCount: 1 })).toEqual({ allow: false, reason: 'last_owner' });
    expect(can(as('owner'), 'members:leave', { ownerCount: 2 })).toBe(true);
  });
});

describe('transferring ownership', () => {
  it('only an owner, and not to themselves', () => {
    expect(can(as('owner'), 'org:transfer_ownership', { target: { userId: 'them', role: 'admin' } })).toBe(true);
    expect(authorize(as('owner'), 'org:transfer_ownership', { target: { userId: 'me', role: 'owner' } })).toEqual({
      allow: false,
      reason: 'self_change',
    });
    expect(can(as('admin'), 'org:transfer_ownership', { target: { userId: 'them', role: 'staff' } })).toBe(false);
  });
});

describe('ranks', () => {
  it('are strictly ordered on the ladder: viewer, staff, admin, owner', () => {
    expect(['viewer', 'staff', 'admin', 'owner'].map(r => rank(r as Role))).toEqual([0, 1, 2, 3]);
  });
});

describe('members:rename', () => {
  const org = 'org-1';
  const actorOf = (role: Role) => ({ userId: 'me', orgId: org, role });
  const target = (role: Role, userId = 'them') => ({ orgId: org, target: { userId, role } });

  it('an admin may rename staff and viewers, not peers or owners', () => {
    expect(can(actorOf('admin'), 'members:rename', target('staff'))).toBe(true);
    expect(can(actorOf('admin'), 'members:rename', target('viewer'))).toBe(true);
    expect(can(actorOf('admin'), 'members:rename', target('admin'))).toBe(false);
    expect(can(actorOf('admin'), 'members:rename', target('owner'))).toBe(false);
  });

  it('an owner may rename anyone else but not themselves', () => {
    expect(can(actorOf('owner'), 'members:rename', target('admin'))).toBe(true);
    expect(can(actorOf('owner'), 'members:rename', target('owner'))).toBe(true);
    expect(can(actorOf('owner'), 'members:rename', target('owner', 'me'))).toBe(false);
  });

  it('staff and viewers may not rename anyone', () => {
    expect(can(actorOf('staff'), 'members:rename', target('viewer'))).toBe(false);
    expect(can(actorOf('viewer'), 'members:rename', target('viewer'))).toBe(false);
  });

  it('is refused in an archived camp and needs a target', () => {
    expect(can({ ...actorOf('owner'), archived: true }, 'members:rename', target('staff'))).toBe(false);
    expect(authorize(actorOf('admin'), 'members:rename', { orgId: org })).toEqual({
      allow: false,
      reason: 'missing_context',
    });
  });
});

describe('member options: check-in and check-out for an instructor', () => {
  const on = (role: Role, options?: Actor['options'], userId = 'me'): Actor => ({ userId, orgId: ORG, role, options });
  const assigned = { orgId: ORG, assignedToClass: true };

  it('the option is refused without the flag, so check-in stays off by default', () => {
    expect(authorize(teaching(), 'attendance:record', assigned)).toEqual({ allow: false, reason: 'role_not_allowed' });
    expect(authorize(teaching([]), 'attendance:record', assigned)).toEqual({
      allow: false,
      reason: 'role_not_allowed',
    });
  });

  it('with the flag, a teacher may record attendance in its assigned classes only', () => {
    const flagged = teaching(['instructor.check_in_out']);
    expect(authorize(flagged, 'attendance:record', assigned)).toEqual({ allow: true });
    expect(authorize(flagged, 'attendance:record', { orgId: ORG })).toEqual({ allow: false, reason: 'not_assigned' });
    expect(authorize(flagged, 'attendance:record', { orgId: ORG, assignedToClass: false })).toEqual({
      allow: false,
      reason: 'not_assigned',
    });
  });

  it('the option grants only the action it names, not the other actions of the teacher', () => {
    const flagged = teaching(['instructor.check_in_out']);
    expect(can(flagged, 'attendance:override', assigned)).toBe(false);
    expect(can(flagged, 'attendance:export', assigned)).toBe(false);
    expect(can(flagged, 'people:read_contact', assigned)).toBe(false);
    expect(can(flagged, 'events:update', assigned)).toBe(false);
  });

  it('is refused for every other role, which keeps its own grants and nothing more', () => {
    for (const role of ['viewer', 'staff', 'admin', 'owner'] as const) {
      const flagged = on(role, ['instructor.check_in_out']);
      const expected = GRANTS[role].has('attendance:record');
      expect(can(flagged, 'attendance:record', assigned), role).toBe(expected);
      expect(can(flagged, 'attendance:override', assigned), role).toBe(GRANTS[role].has('attendance:override'));
    }
    expect(can(on('viewer', ['instructor.check_in_out']), 'attendance:record', assigned)).toBe(false);
  });

  it('projects.read lets a teacher read every project board, with no class scope, and nothing more', () => {
    const withBoards = teaching(['projects.read']);
    expect(can(withBoards, 'tasks:read', { orgId: ORG })).toBe(true);
    expect(can(withBoards, 'tasks:update', { orgId: ORG })).toBe(false);
    expect(can(withBoards, 'attendance:record', assigned)).toBe(false);
  });

  it('a teacher without projects.read cannot read the boards, so the work area sends them to their classes', () => {
    expect(can(teaching(), 'tasks:read', { orgId: ORG })).toBe(false);
    expect(can(teaching(['instructor.check_in_out']), 'tasks:read', { orgId: ORG })).toBe(false);
  });

  it('every option names an action that exists', () => {
    for (const action of Object.values(OPTION_ACTION)) {
      expect(ACTIONS).toContain(action);
    }
  });
});

describe('members:set_options', () => {
  const target = (role: Role, userId = 'them', instructor = true) => ({ userId, role, instructor });
  const set = (actor: Actor, t: { userId: string; role: Role; instructor?: boolean }) =>
    authorize(actor, 'members:set_options', { orgId: ORG, target: t, option: 'instructor.check_in_out' });

  it('an admin or owner may set an option on a teacher', () => {
    expect(set(as('admin', 'a'), target('viewer'))).toEqual({ allow: true });
    expect(set(as('owner', 'o'), target('viewer'))).toEqual({ allow: true });
  });

  it('staff, viewers and instructors in the instructor view may not set options', () => {
    expect(set(as('staff', 's'), target('viewer'))).toEqual({ allow: false, reason: 'role_not_allowed' });
    expect(set(as('viewer', 'v'), target('viewer'))).toEqual({ allow: false, reason: 'role_not_allowed' });
    expect(set(teaching(), target('viewer'))).toEqual({ allow: false, reason: 'role_not_allowed' });
  });

  it('an option can be set only on an instructor in the instructor view', () => {
    expect(set(as('admin', 'a'), target('staff'))).toEqual({ allow: false, reason: 'option_not_for_role' });
    expect(set(as('owner', 'o'), target('viewer', 'them', false))).toEqual({
      allow: false,
      reason: 'option_not_for_role',
    });
  });

  it('an admin may not set an option on itself, and a write needs a target and an option', () => {
    expect(set(as('admin', 'a'), target('viewer', 'a'))).toEqual({ allow: false, reason: 'self_change' });
    expect(authorize(as('admin', 'a'), 'members:set_options', { orgId: ORG, target: target('viewer') })).toEqual({
      allow: false,
      reason: 'missing_context',
    });
  });

  it('is refused in an archived camp', () => {
    expect(
      authorize({ ...as('admin', 'a'), archived: true }, 'members:set_options', {
        orgId: ORG,
        target: target('viewer'),
        option: 'instructor.check_in_out',
      }),
    ).toEqual({ allow: false, reason: 'archived_camp' });
  });
});

describe('instructor view: no staff or admin right from teaching', () => {
  const instructorStaff: Actor = { userId: 'me', orgId: ORG, role: 'staff', instructor: true };

  it('a viewer who teaches cannot read the team, settings, the audit log or invite anyone', () => {
    for (const action of [
      'members:read',
      'members:change_role',
      'org:update',
      'audit:read',
      'members:invite',
    ] as const) {
      expect(can(teaching(), action, { orgId: ORG, newRole: 'viewer' }), action).toBe(false);
    }
  });

  it('a instructor viewer sees the restricted list only, and no tasks or contact details', () => {
    expect(can(teaching(), 'tasks:read', { orgId: ORG })).toBe(false);
    expect(can(teaching(), 'people:read_contact', { orgId: ORG, assignedToClass: true })).toBe(false);
  });

  it('a plain viewer (not an instructor) keeps the viewer grants without the class restriction', () => {
    expect(can(as('viewer'), 'people:read', { orgId: ORG })).toBe(true);
    // Team access is admins and owners only (docs/ROLES.md), so a viewer cannot read the member list.
    expect(can(as('viewer'), 'members:read', { orgId: ORG })).toBe(false);
    expect(can(as('viewer'), 'tasks:read', { orgId: ORG })).toBe(true);
  });

  it('an instructor on staff access keeps every staff grant and is not restricted to assigned classes', () => {
    expect(can(instructorStaff, 'people:create', { orgId: ORG })).toBe(true);
    expect(can(instructorStaff, 'events:read', { orgId: ORG })).toBe(true);
    expect(can(instructorStaff, 'audit:read', { orgId: ORG })).toBe(false);
  });
});
