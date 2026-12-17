import { describe, expect, it } from 'vitest';
import { campGateTarget, landingFor, type LandingFacts, type LandingTarget, type SelectedCampFacts } from '../src';

const teaching: SelectedCampFacts = { instructorView: true, projectsRead: false };
const teachingWithProjects: SelectedCampFacts = { instructorView: true, projectsRead: true };
const viewer: SelectedCampFacts = { instructorView: false, projectsRead: true };
const notTeachingHere: SelectedCampFacts = { instructorView: false, projectsRead: false };

const facts = (overrides: Partial<LandingFacts>): LandingFacts => ({
  home: 'camp',
  parentPortalOn: false,
  instructorPortalOn: false,
  selectedCamp: null,
  ...overrides,
});

describe('landingFor: every fact combination that matters', () => {
  it.each<[string, LandingFacts, LandingTarget]>([
    ['no camps and no guardian link: the camp home', facts({}), 'camp'],
    ['staff in the selected camp: the camp home', facts({ selectedCamp: viewer }), 'camp'],
    ['teacher, no selected camp: the camp home', facts({ home: 'teacher' }), 'camp'],
    [
      'teacher in the instructor view: My classes',
      facts({ home: 'teacher', selectedCamp: teachingWithProjects }),
      'my-classes',
    ],
    [
      'teacher whose selected camp is not their teaching view: the camp home',
      facts({ home: 'teacher', selectedCamp: viewer }),
      'camp',
    ],
    ['guardian, flag on, no camp access: the family area', facts({ home: 'family', parentPortalOn: true }), 'family'],
    [
      'guardian, flag off, no camp access: the camp home, not the family area',
      facts({ home: 'family', parentPortalOn: false }),
      'camp',
    ],
    [
      'guardian with viewer access, flag on: the family area',
      facts({ home: 'family', parentPortalOn: true, selectedCamp: viewer }),
      'family',
    ],
    [
      'guardian with viewer access, flag off: the camp home',
      facts({ home: 'family', parentPortalOn: false, selectedCamp: viewer }),
      'camp',
    ],
    [
      'camp home with the flag on: still the camp home',
      facts({ home: 'camp', parentPortalOn: true, selectedCamp: viewer }),
      'camp',
    ],
    [
      'teacher in the instructor view, portal off: My classes',
      facts({ home: 'teacher', selectedCamp: teachingWithProjects }),
      'my-classes',
    ],
    [
      'teacher in the instructor view, portal on: the teacher home',
      facts({ home: 'teacher', instructorPortalOn: true, selectedCamp: teachingWithProjects }),
      'portal',
    ],
    [
      'teacher in the instructor view without tasks:read, portal on: the teacher home (no work gate)',
      facts({ home: 'teacher', instructorPortalOn: true, selectedCamp: teaching }),
      'portal',
    ],
    [
      'teacher whose selected camp is not their teaching view, portal on: the camp home',
      facts({ home: 'teacher', instructorPortalOn: true, selectedCamp: viewer }),
      'camp',
    ],
    ['no tasks:read in the selected camp: My classes (the gate)', facts({ selectedCamp: teaching }), 'my-classes'],
    [
      'no tasks:read and a guardian home: the gate wins over the family area',
      facts({ home: 'family', parentPortalOn: true, selectedCamp: notTeachingHere }),
      'my-classes',
    ],
  ])('%s', (_name, input, expected) => {
    expect(landingFor(input)).toBe(expected);
  });
});

describe('campGateTarget', () => {
  it.each<[string, SelectedCampFacts | null, LandingTarget | null]>([
    ['no selected camp: no gate', null, null],
    ['readable camp: no gate', viewer, null],
    ['camp without tasks:read: My classes', notTeachingHere, 'my-classes'],
  ])('%s', (_name, selected, expected) => {
    expect(campGateTarget(selected)).toBe(expected);
  });
});
