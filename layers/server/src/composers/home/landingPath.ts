import {
  authorize,
  isInstructorView,
  landingFor,
  resolveHome,
  type Actor,
  type CampFacts,
  type HomeFacts,
  type LandingFacts,
  type LandingTarget,
  type OrgAccess,
  type SelectedCampFacts,
} from '@buxa/domain';
import { instructorPortalOn } from '@buxa/shared/config/features';
import { ROUTES } from '@buxa/shared/config/routes';
import { openableCamps, type Session } from '../../shared/auth/session';
import { getCurrentCamp, toActor } from '../../shared/session/index';
import { guardedCamps } from '../../guardian/guardianPortal';
import { getRuntime } from '../../shared/runtime';
import { withMemberOptions } from '../members/withMemberOptions';
import { preferredHome } from './homePreference';

/** The family area (docs/plans/portals.md, Homes). It sits outside the camp area, so it is not in ROUTES. */
export const PARENT_HOME = '/parent';

/** The path for a landing target. The one place a target becomes a path. */
export function pathFor(target: LandingTarget): string {
  switch (target) {
    case 'family':
      return PARENT_HOME;
    case 'my-classes':
      return ROUTES.myClasses;
    case 'portal':
      return ROUTES.portal;
    case 'camp':
      return ROUTES.camp;
  }
}

/** What the landing and the work pages need to know about a selected camp. The actor must have its member options loaded. */
export function selectedCampFacts(actor: Actor): SelectedCampFacts {
  return {
    instructorView: isInstructorView(actor),
    projectsRead: authorize(actor, 'tasks:read', { orgId: actor.orgId }).allow,
  };
}

/**
 * The facts the home resolver reads, for one person: their access and person roles in every camp they can open, and whether they
 * hold a guardian link. Person roles are read as far as the existing queries allow: only `instructor` is loaded for now.
 */
export async function homeFactsFor(session: Session): Promise<HomeFacts> {
  const { users } = getRuntime().repositories;
  const userId = session.user.id;
  const camps: CampFacts[] = await Promise.all(
    openableCamps(session).map(async camp => ({
      access: camp.role,
      personRoles: (await users.isInstructorIn(userId, camp.orgId, userId)) ? ['instructor' as const] : [],
    })),
  );
  // A guardian link makes the family portal available whatever else the person holds (portals are switchable, P3).
  const guardian = (await guardedCamps(getRuntime().pool, userId)).length > 0;

  return { camps, guardian, preferred: await preferredHome() };
}

/** Everything the landing decision reads for one signed-in person, and the actor for their selected camp (null with no camp). */
export interface LandingContext {
  facts: LandingFacts;
  /** The person's access in the selected camp, or null with no camp. */
  access: OrgAccess | null;
  actor: Actor | null;
}

/** Loads the landing facts for a signed-in person. One place reads them; landingPath and getHomeData both use it. */
export async function landingContext(session: Session): Promise<LandingContext> {
  const home = resolveHome(await homeFactsFor(session));
  const camp = await getCurrentCamp(session);
  const actor = camp === null ? null : await withMemberOptions(toActor(session, camp));
  const selectedCamp = actor === null ? null : selectedCampFacts(actor);

  return {
    facts: {
      home,
      parentPortalOn: getRuntime().config.parentPortal,
      instructorPortalOn: instructorPortalOn(),
      selectedCamp,
    },
    access: camp === null ? null : camp.role,
    actor,
  };
}

/**
 * The page a signed-in person lands on: their home. Sign-in and the camp home both call this, so there is one place that decides.
 * With no session it is the camp home, the page the signed-out path always used.
 *
 * The decision itself is landingFor (libs/domain/src/homes/landing.ts). This loads its facts: the home, the PARENT_PORTAL flag, and
 * the selected camp's instructor view and tasks:read, and BUXA_INSTRUCTOR_PORTAL.
 */
export async function landingPath(session: Session | null): Promise<string> {
  if (!session) {
    return ROUTES.camp;
  }
  if (session.secondStepRequired) {
    return ROUTES.twoStep;
  }

  return pathFor(landingFor((await landingContext(session)).facts));
}
