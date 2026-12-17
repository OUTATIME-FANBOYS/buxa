import 'server-only';
import { isInstructorView, type Actor } from '@buxa/domain';
import type { RosterRow } from '@buxa/contracts';
import { instructorPortalOn } from '@buxa/shared/config/features';
import { getRuntime } from '../../../shared/runtime';
import { notFound } from '../../../shared/http/errors';
import { getCurrentCamp, requireSession, toActor } from '../../../shared/session/index';
import type { AssignedSession } from '../../../classes/ClassService';
import { guarded, type Loaded } from '../classes/load';

/*
 * The instructor portal's reads. Each one is behind the flag (off by default, see config/features.ts) and refuses anyone who is not in
 * the instructor view. The data comes from the class service, which applies the instructor scope (assigned classes only) and
 * returns the names and ages allowlist (RosterRow). Nothing here reads contact, medical, guardian or billing data.
 */

/** The signed-in person's actor for the current camp, or null when there is no camp. */
export async function currentCampActor(): Promise<Actor | null> {
  const session = await requireSession();
  const camp = await getCurrentCamp(session);

  return camp ? toActor(session, camp) : null;
}

function requirePortal(actor: Actor): void {
  if (!instructorPortalOn() || !isInstructorView(actor)) {
    throw notFound('That page does not exist.');
  }
}

/** The instructor's own sessions, each with its own classes (My classes data, through the same scope). */
export async function loadPortalSessions(actor: Actor): Promise<Loaded<AssignedSession[]>> {
  return guarded(async () => {
    requirePortal(actor);
    const outcome = await getRuntime().services.classes.listMyClasses(actor);
    if (!outcome.ok) {
      throw notFound(outcome.failure.message);
    }

    return outcome.value;
  });
}

/** One of the instructor's classes: its name and the roster (name and age per enrolled camper). Not found when not theirs. */
export async function loadPortalRoster(
  actor: Actor,
  classId: string,
): Promise<Loaded<{ className: string; rows: RosterRow[] }>> {
  return guarded(async () => {
    requirePortal(actor);
    const services = getRuntime().services.classes;
    const cls = await services.getClass(actor, classId);
    if (!cls.ok) {
      throw notFound(cls.failure.message);
    }
    const rows = await services.listMyRoster(actor, classId);

    return { className: cls.value.name, rows };
  });
}
