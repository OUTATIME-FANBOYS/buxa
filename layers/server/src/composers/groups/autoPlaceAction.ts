'use server';

import { revalidatePath } from 'next/cache';
import { isUuid, planAutoPlacement, type Actor } from '@buxa/domain';
import { placementPath } from '@buxa/shared/config/routes';
import type { AutoPlaceReason, AutoPlaceResult, AutoPlacementRow, AutoPlacementState } from '@buxa/shared';
import type { GroupService } from '../../groups/GroupService';
import { getRuntime } from '../../shared/runtime';
import { isHttpError } from '../../shared/http/errors';
import { currentActor } from '../common/camp';
import { TOO_MANY, withinBulkLimit } from '../common/listLimits';
import { expectedFailure, NO_CAMP } from '../common/failures';
import { loadSessionGroups } from './loadGroupsPage';
import { checkOf, placementPeople } from './placements';

/** A camper the planner placed (or could not), with the names the rows show. */
interface PlannedCamper {
  personId: string;
  name: string;
}

/**
 * Suggests a group and room for each unplaced camper chosen. Auto-place only proposes: the group and room come from the planner
 * (best age fit, then most space) and every suggestion is checked by the server's dry run, the same one the place dialog uses. Nothing
 * is written here. Staff are not auto-placed; they go through the place dialog. Needs classes:manage, as placing does.
 */
export async function suggestAutoPlacementAction(sessionId: string, personIds: string[]): Promise<AutoPlacementState> {
  if (!withinBulkLimit(personIds)) {
    return { ok: false, message: TOO_MANY };
  }
  const actor = await currentActor();
  if (!actor) {
    return { ok: false, message: NO_CAMP };
  }
  if (!isUuid(sessionId)) {
    return { ok: false, message: 'That session no longer exists.' };
  }

  try {
    const loaded = await loadSessionGroups(actor, sessionId);
    if (!loaded.ok) {
      return {
        ok: false,
        message: loaded.reason === 'not-found' ? 'That session no longer exists.' : 'You cannot see this session.',
      };
    }
    const { groups, rooms } = loaded.value;
    const people = await placementPeople(actor, [...new Set(personIds.filter(isUuid))]);
    const campers: PlannedCamper[] = [...people.values()]
      .filter(p => p.role === 'camper')
      .map(p => ({ personId: p.personId, name: p.name }));

    const services = getRuntime().services.groups;
    const fitting = await fittingGroupsPerCamper(actor, services, sessionId, campers);
    if (fitting === null) {
      return { ok: false, message: 'Could not read the ages for auto-place. Check the session has a start date.' };
    }

    const plan = planAutoPlacement(
      campers.map(c => ({ personId: c.personId, fittingGroupIds: fitting.get(c.personId) ?? [] })),
      groups.map(g => ({ id: g.id, name: g.name, capacity: g.capacity, campers: g.campers, lastRoomId: g.lastRoomId })),
      rooms.map(r => ({ id: r.id, name: r.name, capacity: r.capacity, campers: r.campers })),
    );
    const names = new Map(campers.map(c => [c.personId, c.name] as const));
    const groupName = new Map(groups.map(g => [g.id, g.name] as const));
    const roomName = new Map(rooms.map(r => [r.id, r.name] as const));

    // One dry run per (group, room) pair the plan uses, so the server checks exactly what the rows will place.
    const checked = new Map<string, Map<string, { ready: boolean; message: string; reason: AutoPlaceReason }>>();
    const pairs = new Map<string, { groupId: string; roomId: string; personIds: string[] }>();
    for (const row of plan) {
      if (row.groupId && row.roomId) {
        const key = `${row.groupId}:${row.roomId}`;
        const pair = pairs.get(key) ?? { groupId: row.groupId, roomId: row.roomId, personIds: [] };
        pair.personIds.push(row.personId);
        pairs.set(key, pair);
      }
    }
    for (const [key, pair] of pairs) {
      const preview = await services.previewPlacements(actor, {
        sessionId,
        groupId: pair.groupId,
        roomId: pair.roomId,
        placements: pair.personIds.map(personId => ({ personId, role: 'camper' as const })),
      });
      if (!preview.ok) {
        return { ok: false, message: preview.failure.message };
      }
      const byPerson = new Map<string, { ready: boolean; message: string; reason: AutoPlaceReason }>();
      for (const item of preview.value.items) {
        const check = checkOf(item, names.get(item.personId) ?? 'A person');
        byPerson.set(item.personId, {
          ready: check.kind === 'ok',
          message: check.message,
          reason: check.kind === 'ok' ? 'other' : check.kind,
        });
      }
      checked.set(key, byPerson);
    }

    const rows: AutoPlacementRow[] = plan.map(row => {
      const base = {
        personId: row.personId,
        name: names.get(row.personId) ?? 'A person',
        groupId: row.groupId,
        groupName: row.groupId ? (groupName.get(row.groupId) ?? null) : null,
        roomId: row.roomId,
        roomName: row.roomId ? (roomName.get(row.roomId) ?? null) : null,
      };
      if (!row.groupId) {
        return { ...base, ready: false, message: 'No group fits their age with space left.', reason: 'no-group' };
      }
      if (!row.roomId) {
        return { ...base, ready: false, message: 'No room has space for them.', reason: 'no-room' };
      }
      const check = checked.get(`${row.groupId}:${row.roomId}`)?.get(row.personId);

      return {
        ...base,
        ready: check?.ready ?? false,
        message: check?.ready ? '' : (check?.message ?? 'Could not check this placement.'),
        reason: check?.ready ? null : (check?.reason ?? 'other'),
      };
    });

    return { ok: true, rows };
  } catch (error) {
    if (isHttpError(error) && error.statusCode < 500) {
      return { ok: false, message: error.message || 'Could not suggest placements.' };
    }
    throw error;
  }
}

/**
 * Places the rows the dialog kept, one at a time, through the same assign service as the place dialog. Each placement is checked
 * again on the server, so a row that became invalid since it was suggested is refused, not placed.
 */
export async function applyAutoPlacementAction(
  sessionId: string,
  rows: Array<{ personId: string; groupId: string; roomId: string }>,
): Promise<AutoPlaceResult> {
  if (!withinBulkLimit(rows)) {
    return { ok: false, message: TOO_MANY, placed: 0, refused: [] };
  }
  const actor = await currentActor();
  if (!actor) {
    return { ok: false, message: NO_CAMP, placed: 0, refused: [] };
  }
  if (!isUuid(sessionId)) {
    return { ok: false, message: 'That session no longer exists.', placed: 0, refused: [] };
  }

  let placed = 0;
  const refused: string[] = [];
  try {
    const services = getRuntime().services.groups;
    const valid = rows.filter(r => isUuid(r.personId) && isUuid(r.groupId) && isUuid(r.roomId));
    for (const row of valid) {
      const outcome = await services.assign(actor, {
        sessionId,
        personId: row.personId,
        role: 'camper',
        groupId: row.groupId,
        roomId: row.roomId,
      });
      if (outcome.ok) {
        placed += 1;
      } else {
        refused.push(outcome.failure.message);
      }
    }
  } catch (error) {
    const state = expectedFailure(error, 'Could not place these campers.');
    const message = state.status === 'error' ? state.message : 'Could not place these campers.';

    return { ok: false, message, placed, refused };
  } finally {
    if (placed > 0) {
      revalidatePath(placementPath(sessionId));
    }
  }

  const message =
    refused.length === 0
      ? `${placed} ${placed === 1 ? 'camper is' : 'campers are'} placed.`
      : `Placed ${placed} of ${placed + refused.length}. ${refused.join(' ')}`;

  return { ok: refused.length === 0, message, placed, refused };
}

/**
 * For each camper, the groups their age fits. Null when the session has no start date (the service refuses), so the caller can say
 * why nothing was suggested.
 */
async function fittingGroupsPerCamper(
  actor: Actor,
  services: GroupService,
  sessionId: string,
  campers: readonly PlannedCamper[],
): Promise<Map<string, string[]> | null> {
  if (campers.length === 0) {
    return new Map();
  }
  const fitting = await services.groupsFittingEach(
    actor,
    sessionId,
    campers.map(c => c.personId),
  );

  return fitting.ok ? fitting.value : null;
}
