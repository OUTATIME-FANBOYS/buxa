import type { PlacementClass, PlacementSession } from '@buxa/domain';
import type { ClassLookup } from './RegistrationRepository';

/**
 * The sessions placement reads, built from the camp's classes and the seats each one has taken (enrolled campers and unexpired
 * holds). Both adapters build the facts this way, so the rule sees the same shape in production and in the in-memory tests.
 */
export function placementSessions(
  lookups: readonly ClassLookup[],
  seatsTaken: ReadonlyMap<string, number>,
): PlacementSession[] {
  const sessions = new Map<
    string,
    { sessionId: string; sessionName: string; sessionDay: string; classes: PlacementClass[] }
  >();
  for (const lookup of lookups) {
    let session = sessions.get(lookup.sessionId);
    if (!session) {
      session = {
        sessionId: lookup.sessionId,
        sessionName: lookup.sessionName,
        sessionDay: lookup.sessionDay,
        classes: [],
      };
      sessions.set(lookup.sessionId, session);
    }
    session.classes.push({
      classId: lookup.classId,
      className: lookup.className,
      startsAt: lookup.startsAt,
      endsAt: lookup.endsAt,
      occurrences: lookup.occurrences,
      ageRange: lookup.ageRange,
      capacity: lookup.capacity,
      seatsTaken: seatsTaken.get(lookup.classId) ?? 0,
      datesOutsideSession: lookup.datesOutsideSession ?? false,
    });
  }

  return [...sessions.values()];
}
