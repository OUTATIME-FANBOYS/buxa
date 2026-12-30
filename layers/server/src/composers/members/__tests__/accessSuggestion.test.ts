import { describe, expect, it } from 'vitest';
import type { Member } from '@buxa/contracts';
import type { Actor, OrgAccess } from '@buxa/domain';
import { accessSuggestionFor } from '../accessSuggestion';

const actor = (role: OrgAccess, userId = 'me'): Actor => ({ userId, orgId: 'o1', role });
const member = (over: Partial<Member>): Member => ({
  id: 'u-ana',
  name: 'Ana Ruiz',
  email: 'ana@example.org',
  role: 'viewer',
  instructor: false,
  personRoles: ['admin_staff'],
  personId: 'p-ana',
  familyMissing: [],
  expiresAt: null,
  ...over,
});

describe('accessSuggestionFor: when to offer a different access after roles change', () => {
  it('offers Admin access to an admin or an owner, for a person whose roles call for it', () => {
    for (const role of ['admin', 'owner'] as const) {
      expect(accessSuggestionFor(actor(role), [member({})], 'p-ana')).toEqual({
        direction: 'raise',
        userId: 'u-ana',
        name: 'Ana Ruiz',
        from: 'viewer',
        to: 'admin',
      });
    }
  });

  it('offers nothing to staff and viewers, who cannot change access: they just save the roles', () => {
    for (const role of ['staff', 'viewer'] as const) {
      expect(accessSuggestionFor(actor(role), [member({})], 'p-ana')).toBeNull();
    }
  });

  it('offers nothing when the access already meets the roles, or the roles call only for Viewer', () => {
    expect(accessSuggestionFor(actor('owner'), [member({ role: 'admin' })], 'p-ana')).toBeNull();
    expect(accessSuggestionFor(actor('owner'), [member({ personRoles: ['instructor'] })], 'p-ana')).toBeNull();
    expect(accessSuggestionFor(actor('owner'), [member({ personRoles: ['guardian'] })], 'p-ana')).toBeNull();
  });

  it('offers to lower access that the roles no longer call for, to the access the roles do call for', () => {
    const ana = member({ role: 'admin', personRoles: ['instructor', 'guardian'] });
    expect(accessSuggestionFor(actor('owner'), [ana], 'p-ana')).toEqual({
      direction: 'lower',
      userId: 'u-ana',
      name: 'Ana Ruiz',
      from: 'admin',
      to: 'viewer',
    });
  });

  it('lowers an Organizer to Admin when only the Admin role is left, if another Organizer remains', () => {
    const ana = member({ role: 'owner', personRoles: ['admin_staff'] });
    const other = member({ id: 'u-bo', personId: 'p-bo', role: 'owner', personRoles: ['organizer'] });
    expect(accessSuggestionFor(actor('owner', 'u-bo'), [ana, other], 'p-ana')).toMatchObject({
      direction: 'lower',
      to: 'admin',
    });
  });

  it("never offers to lower a camp's only Organizer", () => {
    const only = member({ role: 'owner', personRoles: ['instructor'] });
    expect(accessSuggestionFor(actor('owner', 'u-other'), [only], 'p-ana')).toBeNull();
  });

  it('never offers to lower Staff access (it is not tied to a role), or when no roles are set', () => {
    expect(
      accessSuggestionFor(actor('owner'), [member({ role: 'staff', personRoles: ['instructor'] })], 'p-ana'),
    ).toBeNull();
    expect(accessSuggestionFor(actor('owner'), [member({ role: 'admin', personRoles: [] })], 'p-ana')).toBeNull();
  });

  it('does not let an admin lower an owner or another admin', () => {
    expect(
      accessSuggestionFor(actor('admin'), [member({ role: 'admin', personRoles: ['guardian'] })], 'p-ana'),
    ).toBeNull();
  });

  it('offers nothing for a person with no login in the camp', () => {
    expect(accessSuggestionFor(actor('owner'), [member({})], 'p-someone-else')).toBeNull();
  });

  it('offers nothing about the actor themselves: nobody changes their own access', () => {
    expect(accessSuggestionFor(actor('owner', 'u-ana'), [member({})], 'p-ana')).toBeNull();
  });

  it('offers Organizer only to an owner: an admin cannot make an owner', () => {
    const organizer = member({ personRoles: ['organizer'] });
    expect(accessSuggestionFor(actor('admin'), [organizer], 'p-ana')).toBeNull();
    expect(accessSuggestionFor(actor('owner'), [organizer], 'p-ana')).toMatchObject({ to: 'owner' });
  });
});
