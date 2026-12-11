import { describe, expect, it } from 'vitest';
import { ORG_ACCESS_KEYS, can, hasChildReferences, hidesChildText, type Actor, type Role } from '../src';

// The rule every task surface asks (childData.ts). A task "has child references" when it @-mentions a camper or is flagged as
// containing child information. Viewers without people:read_child_details see such a task's text replaced.

const ORG = 'org-1';
const as = (role: Role): Actor => ({ userId: `user-${role}`, orgId: ORG, role });
const mentioned = { mentionedPersonIds: ['person-1'] };
const plain = { mentionedPersonIds: [] };

describe('hidesChildText: who may not see a task that names a child', () => {
  // Viewer has no child details; staff, admin and owner have them (people:read_child_details is granted to STAFF and above).
  const matrix: Array<[Role, boolean]> = [
    ['viewer', true],
    ['staff', false],
    ['admin', false],
    ['owner', false],
  ];

  for (const [role, hidden] of matrix) {
    it(`${role}: the text of a task that mentions a camper is ${hidden ? 'hidden' : 'shown'}`, () => {
      expect(hidesChildText(as(role), mentioned)).toBe(hidden);
    });
  }

  it('the flag alone (containsChildInfo) counts as a child reference for a viewer', () => {
    expect(hidesChildText(as('viewer'), { mentionedPersonIds: [], containsChildInfo: true })).toBe(true);
    expect(hidesChildText(as('staff'), { mentionedPersonIds: [], containsChildInfo: true })).toBe(false);
  });

  it('a task with no child reference is never hidden, for any role', () => {
    for (const role of ORG_ACCESS_KEYS) {
      expect(hidesChildText(as(role), plain), role).toBe(false);
      expect(hidesChildText(as(role), { ...plain, containsChildInfo: false }), role).toBe(false);
    }
  });
});

describe('hasChildReferences', () => {
  it('is true for a camper mention or the flag, and false otherwise', () => {
    expect(hasChildReferences(mentioned)).toBe(true);
    expect(hasChildReferences({ mentionedPersonIds: [], containsChildInfo: true })).toBe(true);
    expect(hasChildReferences(plain)).toBe(false);
    expect(hasChildReferences({ mentionedPersonIds: [], containsChildInfo: false })).toBe(false);
  });
});

describe('people:read_child_details is kept as separate from people:read_contact', () => {
  it('no viewer gets child details, so a viewer cannot see a mentioned camper', () => {
    expect(can(as('viewer'), 'people:read_child_details')).toBe(false);
  });

  it('every role that has contact details today also has child details (so day one changes nothing)', () => {
    for (const role of ORG_ACCESS_KEYS) {
      expect(can(as(role), 'people:read_child_details'), role).toBe(can(as(role), 'people:read_contact'));
    }
  });
});
