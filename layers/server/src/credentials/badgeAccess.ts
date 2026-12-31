import { isMinor, type Actor, type LocalDate } from '@buxa/domain';
import type { HouseholdRecord, PeopleRepository, PersonRecord } from '../people/PeopleRepository';

/**
 * The children of a guardian: the non-guardian members of every household where `guardianId` is a guardian. Pure, so the rule that
 * decides who may show a child's badge is written once and tested on its own.
 */
export function childIdsOf(guardianId: string, households: readonly HouseholdRecord[]): string[] {
  const childIds = new Set<string>();
  for (const household of households) {
    const self = household.members.find(member => member.personId === guardianId);
    if (!self?.isGuardian) {
      continue;
    }
    for (const member of household.members) {
      if (member.personId !== guardianId && !member.isGuardian) {
        childIds.add(member.personId);
      }
    }
  }

  return [...childIds];
}

/**
 * The children a signed-in user guards: the minors (a date of birth under 18) among the non-guardian members of the households
 * where one of their linked people is a guardian. Adults in a household are never a guardian's children.
 */
export async function guardedChildIds(
  people: PeopleRepository,
  actor: Pick<Actor, 'userId' | 'orgId'>,
  selves: readonly PersonRecord[],
  today: LocalDate,
): Promise<string[]> {
  const ids = new Set<string>();
  for (const self of selves) {
    const households = await people.householdsOf(actor.userId, actor.orgId, self.id);
    childIdsOf(self.id, households).forEach(id => ids.add(id));
  }
  if (ids.size === 0) {
    return [];
  }
  const members = await people.getMany(actor.userId, actor.orgId, [...ids]);

  return members.filter(m => m.dateOfBirth !== null && isMinor(m, today)).map(m => m.id);
}
