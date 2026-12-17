/**
 * Where a signed-in person is sent: the camp home, the family area, or My classes. Pure, like resolveHome: facts in, a target out.
 *
 * The decision never names a route. The adapter in layers/server (composers/shared/home/landingPath.ts) turns a target into a path.
 * Nothing here grants access: each page still checks permissions on the server.
 */

import type { Home } from './resolveHome';

/** One place a person can land. The adapter maps each to its path. */
export type LandingTarget = 'camp' | 'family' | 'my-classes';

/** The camp the person is working in right now, when they have one. */
export interface SelectedCampFacts {
  /** True when the person is in the instructor view in this camp (a viewer who is an instructor). */
  instructorView: boolean;
  /** True when the person may read tasks here (tasks:read). Without it the work pages cannot load. */
  projectsRead: boolean;
}

export interface LandingFacts {
  /** The home the person resolves to (resolveHome). */
  home: Home;
  /** PARENT_PORTAL. The family area exists only when this is on. */
  parentPortalOn: boolean;
  /** The selected camp, or null when the person has no camp to work in. */
  selectedCamp: SelectedCampFacts | null;
}

/**
 * The gate for the work pages. A selected camp without tasks:read goes to My classes, the page a person in that state can use. Null
 * when there is no selected camp or the camp is readable.
 */
export function campGateTarget(selectedCamp: SelectedCampFacts | null): LandingTarget | null {
  return selectedCamp !== null && !selectedCamp.projectsRead ? 'my-classes' : null;
}

/**
 * The landing for one person. The gate comes first, so no path can send a person to a page that would refuse them. Then:
 * - a family home goes to the family area only while PARENT_PORTAL is on; off, it falls back to the camp home (never a 404);
 * - a teacher's home is My classes only while the selected camp is in the instructor view;
 * - everything else is the camp home.
 *
 * BUXA_INSTRUCTOR_PORTAL is not an input: My classes is not behind that flag (only the portal's own pages are).
 */
export function landingFor(facts: LandingFacts): LandingTarget {
  const gate = campGateTarget(facts.selectedCamp);
  if (gate !== null) {
    return gate;
  }
  if (facts.home === 'family' && facts.parentPortalOn) {
    return 'family';
  }
  if (facts.home === 'teacher' && facts.selectedCamp?.instructorView === true) {
    return 'my-classes';
  }

  return 'camp';
}
