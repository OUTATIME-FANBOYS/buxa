import { STAFF_ROLES, type CampRole } from '@buxa/domain';
import { displayName, type OnSiteQuery } from '@buxa/shared';
import type { CheckInRecord } from './AttendanceRepository';

/** One open visit with what the filters need to know about its person. */
export interface OnSiteCandidate {
  record: CheckInRecord;
  person: { givenName: string; familyName: string; roles: readonly CampRole[] };
  earlierDay: boolean;
}

/** Lower case with accents removed, so "rene" finds "René". */
const searchKey = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

const isWho: Record<OnSiteQuery['who'], (roles: readonly CampRole[]) => boolean> = {
  all: () => true,
  campers: roles => roles.includes('camper'),
  staff: roles => roles.some(role => (STAFF_ROLES as readonly string[]).includes(role)),
};

/**
 * Narrows and orders the visits, given oldest arrival first. The "who" counts follow every other filter, so each choice says how
 * many it would show.
 */
export function filterOnSite<T extends OnSiteCandidate>(
  candidates: readonly T[],
  query: OnSiteQuery,
): { matching: T[]; who: Record<OnSiteQuery['who'], number> } {
  const needle = searchKey(query.name);
  const narrowed = candidates.filter(
    ({ record, person, earlierDay }) =>
      (needle === '' || searchKey(displayName(person)).includes(needle)) &&
      (query.place === null || record.sessionId === query.place || record.classId === query.place) &&
      (!query.earlierOnly || earlierDay),
  );
  const count = (who: OnSiteQuery['who']) => narrowed.filter(c => isWho[who](c.person.roles)).length;
  const matching = narrowed.filter(c => isWho[query.who](c.person.roles));

  return {
    matching: query.order === 'newest' ? matching.reverse() : matching,
    who: { all: narrowed.length, campers: count('campers'), staff: count('staff') },
  };
}

/** The sessions and classes the visits belong to, by name, for the place filter. */
export function placesOf(records: readonly CheckInRecord[]): { id: string; name: string }[] {
  const names = new Map<string, string>();
  for (const { sessionId, sessionName, classId, className } of records) {
    if (sessionId && sessionName) {
      names.set(sessionId, sessionName);
    }
    if (classId && className) {
      names.set(classId, className);
    }
  }

  return [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}
