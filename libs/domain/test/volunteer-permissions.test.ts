import { describe, expect, it } from 'vitest';
import { ACTIONS, can, type Actor } from '../src';

const viewer: Actor = { userId: 'u', orgId: 'o', role: 'viewer' };
const allowed = (actor: Actor) => ACTIONS.filter(action => can(actor, action, { ownerCount: 2 }));

describe('the volunteer view (#608)', () => {
  it('an adult volunteer holds check-in and nothing that reads records', () => {
    expect(allowed({ ...viewer, volunteer: 'check_in' })).toEqual(['org:read', 'members:leave', 'attendance:record']);
  });

  it('a volunteer who may not check in holds no work at all', () => {
    expect(allowed({ ...viewer, volunteer: 'no_check_in' })).toEqual(['org:read', 'members:leave']);
  });

  it('staff and instructor volunteers keep what they had', () => {
    expect(allowed({ ...viewer, role: 'staff', volunteer: 'check_in' })).toEqual(allowed({ ...viewer, role: 'staff' }));
    const teacher: Actor = { ...viewer, instructor: true };
    expect(allowed({ ...teacher, volunteer: 'check_in' })).toEqual(allowed(teacher));
  });
});
