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
  expiresAt: null,
  ...over,
});

describe('accessSuggestionFor: when to offer a higher access after roles change', () => {
  it('offers Admin access to an admin or an owner, for a person whose roles call for it', () => {
    for (const role of ['admin', 'owner'] as const) {
      expect(accessSuggestionFor(actor(role), [member({})], 'p-ana')).toEqual({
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

  it('never offers to lower access', () => {
    expect(accessSuggestionFor(actor('owner'), [member({ role: 'owner' })], 'p-ana')).toBeNull();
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
