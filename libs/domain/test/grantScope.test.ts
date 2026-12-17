import { describe, expect, it } from 'vitest';
import { GRANT_SCOPE, MEMBER_OPTIONS, OPTION_ACTION, authorize, type Actor } from '../src/permissions';

const ORG = 'org-grant-scope';
const instructor = (options: Actor['options']): Actor => ({
  userId: 'u-instructor',
  orgId: ORG,
  role: 'viewer',
  instructor: true,
  options,
});

describe('grant scope', () => {
  it('gives every option a scope', () => {
    for (const option of MEMBER_OPTIONS) {
      expect(GRANT_SCOPE[option]).toBeDefined();
    }
  });

  it('limits check-in to assigned classes, and leaves the project boards camp-wide', () => {
    expect(GRANT_SCOPE['instructor.check_in_out']).toBe('assigned_classes');
    expect(GRANT_SCOPE['projects.read']).toBe('camp');
  });

  it('denies a check-in grant for a class the instructor is not assigned to', () => {
    const actor = instructor(['instructor.check_in_out']);
    const action = OPTION_ACTION['instructor.check_in_out'];

    expect(authorize(actor, action, { orgId: ORG, assignedToClass: false })).toEqual({
      allow: false,
      reason: 'not_assigned',
    });
    expect(authorize(actor, action, { orgId: ORG, assignedToClass: true }).allow).toBe(true);
  });

  it('does not limit the project boards to assigned classes', () => {
    const actor = instructor(['projects.read']);

    expect(authorize(actor, OPTION_ACTION['projects.read'], { orgId: ORG, assignedToClass: false }).allow).toBe(true);
  });
});
