import { describe, expect, it } from 'vitest';
import type { PersonRole } from '../roles/roles';
import { placementRoleFor, ageFits } from './placement';
import { STAFF_ROLES, briefRefusal } from './refusals';

describe('placementRoleFor', () => {
  it('places a camper as a camper, and a camper who is also a participant as a camper', () => {
    expect(placementRoleFor(['camper'])).toBe('camper');
    expect(placementRoleFor(['camper', 'participant'])).toBe('camper');
  });

  it('places a staff member as staff, and a guardian who is also an instructor as staff', () => {
    expect(placementRoleFor(['instructor'])).toBe('staff');
    expect(placementRoleFor(['organizer'])).toBe('staff');
    expect(placementRoleFor(['admin_staff'])).toBe('staff');
    expect(placementRoleFor(['guardian', 'instructor'])).toBe('staff');
  });

  it('does not place a participant on their own, or a guardian on their own', () => {
    expect(placementRoleFor(['participant'])).toBeNull();
    expect(placementRoleFor(['guardian'])).toBeNull();
    expect(placementRoleFor([])).toBeNull();
  });

  it('keeps participants out of the staff roles the ratio counts', () => {
    expect(STAFF_ROLES).not.toContain('participant');
    expect(placementRoleFor(['participant'] as PersonRole[])).toBeNull();
  });
});

describe('ageFits', () => {
  it('takes anyone when the group has no age range', () => {
    expect(ageFits(null, null, '2027-07-05')).toBe(true);
  });

  it('refuses someone with no date of birth when the group has a range', () => {
    expect(ageFits({ minAge: 8, maxAge: 12 }, null, '2027-07-05')).toBe(false);
  });

  it('checks the age on the first day of the session', () => {
    expect(ageFits({ minAge: 8, maxAge: 12 }, '2015-07-06', '2027-07-05')).toBe(true);
    expect(ageFits({ minAge: 8, maxAge: 12 }, '2015-07-05', '2027-07-05')).toBe(true);
    expect(ageFits({ minAge: 8, maxAge: 12 }, '2015-07-04', '2027-07-05')).toBe(true);
    expect(ageFits({ minAge: 8, maxAge: 12 }, '2020-07-06', '2027-07-05')).toBe(false);
  });
});

describe('briefRefusal', () => {
  it('says the age refusal as below or above the range', () => {
    expect(briefRefusal({ kind: 'refuse', reason: 'age_out_of_range', age: 6, range: { minAge: 8, maxAge: 12 } })).toBe(
      'below the minimum age',
    );
    expect(
      briefRefusal({ kind: 'refuse', reason: 'age_out_of_range', age: 14, range: { minAge: 8, maxAge: 12 } }),
    ).toBe('above the maximum age');
  });
});
