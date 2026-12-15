import { describe, expect, it } from 'vitest';
import { qualifyingHomes, resolveHome, type CampFacts, type HomeFacts } from '../src';

const camp = (access: CampFacts['access'], personRoles: CampFacts['personRoles'] = []): CampFacts => ({
  access,
  personRoles,
});
const facts = (overrides: Partial<HomeFacts> = {}): HomeFacts => ({ camps: [], guardian: false, ...overrides });

describe('resolveHome: one case per rule (docs/plans/portals.md)', () => {
  it.each<[string, HomeFacts, string]>([
    ['rule 1: a guardian with no camp access goes to family', facts({ guardian: true }), 'family'],
    ['rule 2: owner, admin or staff goes to camp', facts({ camps: [camp('owner')] }), 'camp'],
    ['rule 2: admin goes to camp', facts({ camps: [camp('admin')] }), 'camp'],
    ['rule 2: staff goes to camp', facts({ camps: [camp('staff')] }), 'camp'],
    [
      'rule 3: a teacher with viewer access goes to teacher',
      facts({ camps: [camp('viewer', ['instructor'])] }),
      'teacher',
    ],
    [
      'rule 3: a teacher with no staff-level access in any camp goes to teacher, even with another camp as viewer',
      facts({ camps: [camp('viewer', ['instructor']), camp('viewer')] }),
      'teacher',
    ],
    [
      'rule 2 over rule 3: a teacher with staff access in any camp goes to camp',
      facts({ camps: [camp('staff'), camp('viewer', ['instructor'])] }),
      'camp',
    ],
    [
      'rule 2: a staff-level teacher goes to camp, not teacher',
      facts({ camps: [camp('staff', ['instructor'])] }),
      'camp',
    ],
    [
      'a guardian with staff access goes to camp, not family',
      facts({ camps: [camp('staff')], guardian: true }),
      'camp',
    ],
    [
      'a guardian with viewer access in a camp goes to family (P2: family needs no staff-level access)',
      facts({ camps: [camp('viewer')], guardian: true }),
      'family',
    ],
    [
      'a guardian who teaches with viewer access goes to teacher, not family',
      facts({ camps: [camp('viewer', ['instructor'])], guardian: true }),
      'teacher',
    ],
    [
      'rule 4 is off: a participant with viewer access has no qualifying home, so camp',
      facts({ camps: [camp('viewer', ['participant'])] }),
      'camp',
    ],
    ['a person with no camp access and no guardian link has no qualifying home, so camp', facts(), 'camp'],
    ['a viewer with no person roles has no qualifying home, so camp', facts({ camps: [camp('viewer')] }), 'camp'],
  ])('%s', (_name, input, expected) => {
    expect(resolveHome(input)).toBe(expected);
  });
});

describe('resolveHome: tie-breaks and preference (rule 5)', () => {
  it('a teacher who is also a participant, with no staff access, goes to teacher (teacher ranks above volunteer)', () => {
    const input = facts({ camps: [camp('viewer', ['instructor', 'participant'])] });
    expect(qualifyingHomes(input, true)).toEqual(['teacher', 'volunteer']);
    expect(resolveHome(input, true)).toBe('teacher');
    expect(resolveHome(input)).toBe('teacher');
  });

  it('a participant with no staff access goes to volunteer only when the volunteer home is live', () => {
    const input = facts({ camps: [camp('viewer', ['participant'])] });
    expect(resolveHome(input, true)).toBe('volunteer');
    expect(resolveHome(input, false)).toBe('camp');
  });

  it('a volunteer preference is honoured only when the volunteer home is live', () => {
    const input = facts({ camps: [camp('viewer', ['participant'])], preferred: 'volunteer' });
    expect(resolveHome(input, true)).toBe('volunteer');
    expect(resolveHome(input, false)).toBe('camp');
  });

  it('a stored preference wins over the first qualifying home when it qualifies', () => {
    const input = facts({ camps: [camp('viewer', ['instructor'])], preferred: 'teacher' });
    expect(resolveHome(input)).toBe('teacher');
  });

  it('a stored preference that does not qualify is ignored', () => {
    expect(resolveHome(facts({ camps: [camp('staff')], preferred: 'family' }))).toBe('camp');
    expect(resolveHome(facts({ guardian: true, preferred: 'camp' }))).toBe('family');
  });

  it('with no preference stored (null or absent), the first qualifying home in table order is used', () => {
    expect(resolveHome(facts({ camps: [camp('staff')], preferred: null }))).toBe('camp');
    expect(resolveHome(facts({ guardian: true }))).toBe('family');
  });

  it('a person with no qualifying home gets the camp home, with or without a preference', () => {
    expect(qualifyingHomes(facts())).toEqual([]);
    expect(resolveHome(facts())).toBe('camp');
    expect(resolveHome(facts({ preferred: 'family' }))).toBe('camp');
  });
});
