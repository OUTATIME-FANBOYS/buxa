/**
 * Which home screen a person's landing shows: the admin home, the teacher home, the family home, or the plain camp home. Pure, like
 * landingFor, which it reads: the kind is derived from the landing target, so the routing rule has one source.
 *
 * It only chooses the screen's data shape. Nothing here grants access: getHomeData still returns only what the person may see.
 */

import { landingFor, type LandingFacts, type LandingTarget } from './landing';
import { orgAccessPriority, type OrgAccess } from '../roles/roles';

export type HomeKind = 'admin' | 'teacher' | 'parent' | 'camp';

/** Staff-level access or above (owner, admin, staff) sees the admin home on the camp target. */
const isStaffLevel = (access: OrgAccess): boolean => orgAccessPriority(access) <= orgAccessPriority('staff');

/**
 * The kind for a landing target. `access` is the person's access in the selected camp, or null with no camp. `camp` maps to admin for
 * staff-level access and to camp otherwise; `my-classes` and `portal` are the teacher home; `family` is the parent home.
 */
export function kindForTarget(target: LandingTarget, access: OrgAccess | null): HomeKind {
  switch (target) {
    case 'family':
      return 'parent';
    case 'my-classes':
    case 'portal':
      return 'teacher';
    case 'camp':
      return access !== null && isStaffLevel(access) ? 'admin' : 'camp';
  }
}

/** The home kind for one person: landingFor picks the target, then the target picks the kind. */
export function homeKindFor(facts: LandingFacts, access: OrgAccess | null): HomeKind {
  return kindForTarget(landingFor(facts), access);
}
