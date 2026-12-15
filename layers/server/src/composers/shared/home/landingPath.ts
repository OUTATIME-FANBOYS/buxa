import { resolveHome, type CampFacts, type HomeFacts } from '@buxa/domain';
import { ROUTES } from '@buxa/shared/config/routes';
import { openableCamps, type Session } from '../../../shared/auth/session';
import { guardedCamps } from '../../../guardian/guardianPortal';
import { getRuntime } from '../../../shared/runtime';

/** The family area (docs/plans/portals.md, Homes). It sits outside the camp area, so it is not in ROUTES. */
export const PARENT_HOME = '/parent';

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
  // A guardian link only decides the family home when the person has no camp access, so it is read only then.
  const guardian = camps.length === 0 && (await guardedCamps(getRuntime().pool, userId)).length > 0;

  return { camps, guardian };
}

/**
 * The page a signed-in person lands on: their home. Sign-in and the camp home both call this, so there is one place that decides.
 * With no session it is the camp home, the page the signed-out path always used.
 */
export async function landingPath(session: Session | null): Promise<string> {
  if (!session) {
    return ROUTES.camp;
  }
  const home = resolveHome(await homeFactsFor(session));

  return home === 'family' ? PARENT_HOME : ROUTES.camp;
}
