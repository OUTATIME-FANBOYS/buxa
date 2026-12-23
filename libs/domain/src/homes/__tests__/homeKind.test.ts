import { describe, expect, it } from 'vitest';
import { homeKindFor, kindForTarget, type HomeKind } from '../homeKind';
import type { LandingFacts, SelectedCampFacts } from '../landing';
import type { OrgAccess } from '../../roles/roles';

const instructorOk: SelectedCampFacts = { instructorView: true, projectsRead: true };
const instructorNoBoards: SelectedCampFacts = { instructorView: true, projectsRead: false };
const plainViewer: SelectedCampFacts = { instructorView: false, projectsRead: true };

describe('kindForTarget', () => {
  it.each<[string, Parameters<typeof kindForTarget>, HomeKind]>([
    ['family target is the parent home', ['family', 'viewer'], 'parent'],
    ['my-classes target is the teacher home', ['my-classes', 'viewer'], 'teacher'],
    ['portal target is the teacher home', ['portal', 'viewer'], 'teacher'],
    ['owner on the camp target is the admin home', ['camp', 'owner'], 'admin'],
    ['admin on the camp target is the admin home', ['camp', 'admin'], 'admin'],
    ['staff on the camp target is the admin home', ['camp', 'staff'], 'admin'],
    ['viewer on the camp target is the plain camp home', ['camp', 'viewer'], 'camp'],
    ['no camp on the camp target is the plain camp home', ['camp', null], 'camp'],
  ])('%s', (_name, args, expected) => {
    expect(kindForTarget(args[0], args[1])).toBe(expected);
  });
});

describe('homeKindFor (landingFor picks the target, the target picks the kind)', () => {
  const cases: [string, LandingFacts, OrgAccess | null, HomeKind][] = [
    // Outcome 1-3: staff-level access on the camp home.
    [
      'owner',
      { home: 'camp', parentPortalOn: true, instructorPortalOn: false, selectedCamp: plainViewer },
      'owner',
      'admin',
    ],
    [
      'admin',
      { home: 'camp', parentPortalOn: true, instructorPortalOn: false, selectedCamp: plainViewer },
      'admin',
      'admin',
    ],
    [
      'staff',
      { home: 'camp', parentPortalOn: true, instructorPortalOn: false, selectedCamp: plainViewer },
      'staff',
      'admin',
    ],
    // Outcome 4: a plain viewer with no instructor flag.
    [
      'plain viewer',
      { home: 'camp', parentPortalOn: true, instructorPortalOn: false, selectedCamp: plainViewer },
      'viewer',
      'camp',
    ],
    // Outcomes 5-8: teachers. Board access does not change the kind; the gate only changes the target.
    [
      'teacher with boards and check-in',
      { home: 'teacher', parentPortalOn: true, instructorPortalOn: true, selectedCamp: instructorOk },
      'viewer',
      'teacher',
    ],
    [
      'teacher with no board access',
      { home: 'teacher', parentPortalOn: true, instructorPortalOn: true, selectedCamp: instructorNoBoards },
      'viewer',
      'teacher',
    ],
    // Outcome 9: a guardian with no camp access.
    [
      'guardian, no camp',
      { home: 'family', parentPortalOn: true, instructorPortalOn: false, selectedCamp: null },
      null,
      'parent',
    ],
    // The family home is off without PARENT_PORTAL: it falls back to the camp home, never a parent screen.
    [
      'guardian, portal off',
      { home: 'family', parentPortalOn: false, instructorPortalOn: false, selectedCamp: null },
      null,
      'camp',
    ],
  ];

  it.each(cases)('%s', (_name, facts, access, expected) => {
    expect(homeKindFor(facts, access)).toBe(expected);
  });

  it('a home that is not a landing home never yields the teacher kind without an instructor camp', () => {
    const facts: LandingFacts = {
      home: 'teacher',
      parentPortalOn: true,
      instructorPortalOn: false,
      selectedCamp: plainViewer,
    };
    expect(homeKindFor(facts, 'viewer')).toBe('camp');
  });
});
