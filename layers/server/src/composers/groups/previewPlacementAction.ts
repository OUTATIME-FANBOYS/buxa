'use server';

import { can, isUuid } from '@buxa/domain';
import type { PlacementPreviewState } from '@buxa/shared';
import { isHttpError } from '../../shared/http/errors';
import { getRuntime } from '../../shared/runtime';
import { currentActor } from '../common/camp';
import { TOO_MANY, withinBulkLimit } from '../common/listLimits';
import { NO_CAMP } from '../common/failures';
import { checkOf, NOT_PLACEABLE, placementPeople } from './placements';

/** What the place dialog has chosen so far. The group and room are null until the person has picked them. */
export interface PlacementPreviewInput {
  sessionId: string;
  personIds: string[];
  groupId: string | null;
  roomId: string | null;
}

/**
 * The dry run the place dialog shows before anyone is placed. It runs the same rule the placement runs (the service's dry run), in
 * the same order, without locks or writes. It also says which groups fit the chosen campers' ages. Nothing here is decided on the
 * screen: the checks and the group list come from the server. Needs classes:manage, as placing does.
 */
export async function previewPlacementAction(input: PlacementPreviewInput): Promise<PlacementPreviewState> {
  if (!withinBulkLimit(input.personIds)) {
    return { ok: false, message: TOO_MANY };
  }
  const actor = await currentActor();
  if (!actor) {
    return { ok: false, message: NO_CAMP };
  }
  if (!isUuid(input.sessionId)) {
    return { ok: false, message: 'That session no longer exists.' };
  }
  const personIds = [...new Set(input.personIds.filter(isUuid))];

  try {
    const people = await placementPeople(actor, personIds);
    const placeable = personIds.flatMap(personId => {
      const person = people.get(personId);

      return person?.role ? [{ personId, name: person.name, role: person.role }] : [];
    });
    const unplaceable = personIds.flatMap(personId => {
      const person = people.get(personId);

      return person?.role ? [] : [{ personId, name: person?.name ?? 'A person', kind: 'other' as const }];
    });

    const services = getRuntime().services.groups;
    const fitting = await services.groupsFittingAges(
      actor,
      input.sessionId,
      placeable.filter(p => p.role === 'camper').map(p => p.personId),
    );
    if (!fitting.ok) {
      return { ok: false, message: fitting.failure.message };
    }

    const canOverride = can(actor, 'attendance:override');
    const { groupId, roomId } = input;
    if (groupId === null || roomId === null || !isUuid(groupId) || !isUuid(roomId)) {
      return { ok: true, fitGroupIds: fitting.value, canOverride, checks: null };
    }

    const checks = [];
    if (placeable.length > 0) {
      const preview = await services.previewPlacements(actor, {
        sessionId: input.sessionId,
        groupId,
        roomId,
        placements: placeable.map(p => ({ personId: p.personId, role: p.role })),
      });
      if (!preview.ok) {
        return { ok: false, message: preview.failure.message };
      }
      for (const item of preview.value.items) {
        const name = placeable.find(p => p.personId === item.personId)?.name ?? 'A person';
        checks.push(checkOf(item, name));
      }
    }
    for (const person of unplaceable) {
      checks.push({ personId: person.personId, name: person.name, kind: person.kind, message: NOT_PLACEABLE });
    }

    return { ok: true, fitGroupIds: fitting.value, canOverride, checks };
  } catch (error) {
    if (isHttpError(error) && error.statusCode < 500) {
      return { ok: false, message: error.message || 'Could not check this placement.' };
    }
    throw error;
  }
}
