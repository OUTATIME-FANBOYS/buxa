import { describe, expect, it } from 'vitest';
import type { Actor } from '../permissions';
import {
  canAddProjectMember,
  canManageProjectMembers,
  canRemoveProjectMember,
  canSeeProject,
  initialProjectMembers,
  type ProjectMember,
} from './membership';

const as = (role: Actor['role'], instructor = false) => ({ userId: 'u', orgId: 'o', role, instructor }) as Actor;

const creator = 'creator-id';
const members: ProjectMember[] = [
  { personId: creator, role: 'creator', access: 'edit' },
  { personId: 'ana', role: 'member', access: 'edit' },
];

describe('initialProjectMembers', () => {
  it('always includes the creator, even when they are not picked', () => {
    expect(initialProjectMembers(creator, ['ana'])).toEqual(members);
    expect(initialProjectMembers(creator, [])).toEqual([{ personId: creator, role: 'creator', access: 'edit' }]);
  });

  it('lists each picked person once and never repeats the creator', () => {
    expect(initialProjectMembers(creator, [creator, 'ana', 'ana'])).toEqual(members);
  });
});

describe('an owner as a project participant', () => {
  it('is the creator of a project they make, and sees it as its member', () => {
    const made = initialProjectMembers('owner-id', []);
    expect(made).toEqual([{ personId: 'owner-id', role: 'creator', access: 'edit' }]);
    expect(
      canSeeProject(
        as('owner'),
        made.some(m => m.personId === 'owner-id'),
      ),
    ).toBe(true);
  });

  it('cannot see a project another person made unless they are added to it', () => {
    expect(canSeeProject(as('owner'), false)).toBe(false);
  });
});

describe('canManageProjectMembers (the board permission)', () => {
  it('lets admins and owners add and remove members (an owner must still see the project to act on it)', () => {
    expect(canManageProjectMembers(as('admin'))).toBe(true);
    expect(canManageProjectMembers(as('owner'))).toBe(true);
  });

  it('refuses staff, viewers and the teaching view', () => {
    expect(canManageProjectMembers(as('staff'))).toBe(false);
    expect(canManageProjectMembers(as('viewer'))).toBe(false);
    expect(canManageProjectMembers(as('viewer', true))).toBe(false);
  });

  it('refuses an unknown role', () => {
    expect(canManageProjectMembers({ role: 'teacher' } as unknown as Actor)).toBe(false);
  });
});

describe('canSeeProject', () => {
  it('lets an admin see every project, member or not', () => {
    expect(canSeeProject(as('admin'), false)).toBe(true);
    expect(canSeeProject(as('admin'), true)).toBe(true);
  });

  it('lets an owner see a project only as a member (owners are participants, like staff)', () => {
    expect(canSeeProject(as('owner'), false)).toBe(false);
    expect(canSeeProject(as('owner'), true)).toBe(true);
  });

  it('lets staff, viewers and instructors see a project only as a member', () => {
    expect(canSeeProject(as('staff'), false)).toBe(false);
    expect(canSeeProject(as('staff'), true)).toBe(true);
    expect(canSeeProject(as('viewer'), false)).toBe(false);
    expect(canSeeProject(as('viewer'), true)).toBe(true);
    expect(canSeeProject(as('viewer', true), false)).toBe(false);
    expect(canSeeProject(as('viewer', true), true)).toBe(true);
  });

  it('fails closed for an unknown role, even as a member', () => {
    expect(canSeeProject({ role: 'teacher' } as unknown as Actor, false)).toBe(false);
    expect(canSeeProject({ role: 'teacher' } as unknown as Actor, true)).toBe(false);
  });
});

describe('canAddProjectMember', () => {
  it('adds a person who is not yet a member', () => {
    expect(canAddProjectMember(members, 'bo')).toEqual({ allow: true });
  });

  it('refuses a person who is already a member', () => {
    expect(canAddProjectMember(members, 'ana')).toEqual({ allow: false, reason: 'already_a_member' });
    expect(canAddProjectMember(members, creator)).toEqual({ allow: false, reason: 'already_a_member' });
  });
});

describe('canRemoveProjectMember', () => {
  it('removes a member who is not the creator while others remain', () => {
    expect(canRemoveProjectMember(members, 'ana')).toEqual({ allow: true });
  });

  it('never removes the creator', () => {
    expect(canRemoveProjectMember(members, creator)).toEqual({ allow: false, reason: 'creator_always_member' });
  });

  it('refuses to remove the last member', () => {
    const lastOnly: ProjectMember[] = [{ personId: 'ana', role: 'member', access: 'edit' }];
    expect(canRemoveProjectMember(lastOnly, 'ana')).toEqual({ allow: false, reason: 'last_member' });
  });

  it('refuses a person who is not a member', () => {
    expect(canRemoveProjectMember(members, 'bo')).toEqual({ allow: false, reason: 'not_a_member' });
  });
});
