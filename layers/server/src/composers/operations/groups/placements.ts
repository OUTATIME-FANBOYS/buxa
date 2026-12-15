import 'server-only';
import { describeAssignmentRefusal, placementRoleFor, type Actor, type AssignRole } from '@buxa/domain';
import type { PlacementCheck, PlacementCheckKind } from '@buxa/shared';
import type { AssignmentDecision } from '@buxa/domain';
import type { PlacementPreviewItem } from '../../../groups/GroupService';
import { getRuntime } from '../../../shared/runtime';

/** A chosen person with the name the dialog shows and the role their record gives them (null when they cannot be placed). */
export interface PlacementPerson {
  personId: string;
  name: string;
  role: AssignRole | null;
}

/** The copy for a person whose record has no camper or staff role (a guardian, or a participant on their own). */
export const NOT_PLACEABLE = 'This person is not a camper or staff, so they cannot be placed in a group.';

/**
 * The chosen people, each with their name and placement role read from their record. A person not in the camp comes back with no
 * name and no role. Reads through the people service, so the viewer's own permissions apply.
 */
export async function placementPeople(
  actor: Actor,
  personIds: readonly string[],
): Promise<Map<string, PlacementPerson>> {
  const people = await getRuntime().services.people.list(actor);
  const byId = new Map(people.map(p => [p.id, p] as const));

  return new Map(
    personIds.map(personId => {
      const person = byId.get(personId);
      const role = person ? placementRoleFor(person.roles) : null;

      return [
        personId,
        { personId, name: person ? `${person.givenName} ${person.familyName}` : 'A person', role },
      ] as const;
    }),
  );
}

/** The check a refusal belongs to, for the dialog's check list. */
export function checkKindOf(decision: AssignmentDecision): PlacementCheckKind {
  if (decision.kind === 'allow') {
    return 'ok';
  }
  switch (decision.reason) {
    case 'age_unknown':
    case 'age_out_of_range':
      return 'age';
    case 'group_full':
      return 'space';
    case 'ratio':
      return 'ratio';
    case 'room_overlap':
    case 'room_full':
      return 'room';
    default:
      return 'other';
  }
}

/** One dry-run item as a check the dialog shows: its kind, and the sentence when it is a refusal. */
export function checkOf(item: PlacementPreviewItem, name: string): PlacementCheck {
  const { decision } = item;

  return {
    personId: item.personId,
    name,
    kind: checkKindOf(decision),
    message: decision.kind === 'allow' ? '' : describeAssignmentRefusal(decision),
  };
}
