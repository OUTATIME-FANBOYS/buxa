import type { Actor } from '@buxa/domain';
import type { AttendanceEntry } from '@buxa/contracts';
import type { CheckInRecord } from './AttendanceRepository';
import type { OrgRepository } from '../orgs/OrgRepository';
import type { PeopleRepository } from '../people/PeopleRepository';
import { displayName } from '@buxa/shared/name';
import type { PickupOption } from './AttendanceService';

/**
 * Visits as the screens show them: names resolved, one lookup for the people and one for the staff. Order is kept.
 */
export async function toEntries(
  deps: { people: PeopleRepository; orgs: OrgRepository },
  actor: Pick<Actor, 'userId' | 'orgId'>,
  records: readonly CheckInRecord[],
): Promise<AttendanceEntry[]> {
  const personIds = records.flatMap(r =>
    r.collectedByPersonId === null ? [r.personId] : [r.personId, r.collectedByPersonId],
  );
  const staffIds = records.flatMap(r => [r.checkedInBy, r.checkedOutBy].filter(id => id !== null));
  const [named, staff] = await Promise.all([
    deps.people.getMany(actor.userId, actor.orgId, [...new Set(personIds)]),
    deps.orgs.memberNames(actor.userId, actor.orgId, [...new Set(staffIds)]),
  ]);
  const personNames = new Map(named.map(p => [p.id, displayName(p)] as const));
  const staffNames = new Map(staff.map(m => [m.id, m.name] as const));
  const staffName = (id: string | null): string | null => (id === null ? null : (staffNames.get(id) ?? null));

  return records.map(r => ({
    id: r.id,
    personId: r.personId,
    personName: personNames.get(r.personId) ?? 'Unknown person',
    checkedInAt: r.checkedInAt,
    checkedInByName: staffName(r.checkedInBy),
    method: r.method,
    checkedOutAt: r.checkedOutAt,
    checkedOutByName: staffName(r.checkedOutBy),
    collectedByName: r.collectedByPersonId === null ? null : (personNames.get(r.collectedByPersonId) ?? null),
    overrideReason: r.overrideReason,
    note: r.note,
    sessionName: r.sessionName,
    className: r.className,
  }));
}

/**
 * Who may collect each child: a guardian with can_pickup in one of the child's households, keyed by person id, with the relationship
 * the link records. A child is never their own collector. One household lookup however many children.
 */
async function collectorsOfMany(
  people: PeopleRepository,
  actor: Pick<Actor, 'userId' | 'orgId'>,
  childIds: readonly string[],
): Promise<Map<string, Map<string, string>>> {
  const found = new Map(childIds.map(id => [id, new Map<string, string>()] as const));
  for (const household of await people.householdsWith(actor.userId, actor.orgId, childIds)) {
    const guardians = household.members.filter(m => m.isGuardian && m.canPickup);
    for (const child of household.members) {
      const collectors = found.get(child.personId);
      for (const guardian of guardians) {
        if (collectors && guardian.personId !== child.personId && !collectors.has(guardian.personId)) {
          collectors.set(guardian.personId, guardian.relationship);
        }
      }
    }
  }

  return found;
}

export async function authorisedCollectors(
  people: PeopleRepository,
  actor: Pick<Actor, 'userId' | 'orgId'>,
  childId: string,
): Promise<Map<string, string>> {
  return (await collectorsOfMany(people, actor, [childId])).get(childId) ?? new Map<string, string>();
}

/** The people each child can be collected by, named and sorted by name, keyed by the child. */
export async function pickupOptionsForMany(
  people: PeopleRepository,
  actor: Pick<Actor, 'userId' | 'orgId'>,
  childIds: readonly string[],
): Promise<Map<string, PickupOption[]>> {
  const collectors = await collectorsOfMany(people, actor, childIds);
  const guardianIds = new Set([...collectors.values()].flatMap(c => [...c.keys()]));
  const named = await people.getMany(actor.userId, actor.orgId, [...guardianIds]);
  const names = new Map(named.map(p => [p.id, displayName(p)] as const));

  return new Map(
    [...collectors].map(([childId, links]) => [
      childId,
      [...links]
        .flatMap(([personId, relationship]) => {
          const name = names.get(personId);

          return name === undefined ? [] : [{ personId, name, relationship }];
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    ]),
  );
}

/** The people one child can be collected by. */
export async function pickupOptionsFor(
  people: PeopleRepository,
  actor: Pick<Actor, 'userId' | 'orgId'>,
  childId: string,
): Promise<PickupOption[]> {
  return (await pickupOptionsForMany(people, actor, [childId])).get(childId) ?? [];
}
