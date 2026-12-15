import type { AssignmentDecision, AssignmentFacts, AssignRole } from '@buxa/domain';
import type { AssignRequest, AssignmentRule } from './GroupRepository';

/** One placement as a dry run reads it: the request, the facts the store gave for it, and where the person is placed now (if anywhere). */
export interface PreviewRead {
  request: AssignRequest;
  /** Counts exclude the person, as they do for a real placement. */
  facts: AssignmentFacts;
  current: { groupId: string; roomId: string; role: AssignRole } | null;
}

/**
 * Decides a batch in the order the real placements would run. A real batch places one person at a time, each in its own transaction,
 * so an allowed placement is already counted for the people after it, and a person moved out of a place stops counting there. A
 * refused placement changes nothing. Both repositories call this, so the dry run and the real run agree on the same store.
 */
export function decidePlacements(reads: readonly PreviewRead[], rule: AssignmentRule): AssignmentDecision[] {
  const allowed: PreviewRead[] = [];

  return reads.map(read => {
    const decision = rule(withEarlierPlacements(read, allowed));
    if (decision.kind === 'allow') {
      allowed.push(read);
    }

    return decision;
  });
}

/** The read's facts with the allowed placements before it applied: each one leaves its old place and takes its new one. */
function withEarlierPlacements(read: PreviewRead, earlier: readonly PreviewRead[]): AssignmentFacts {
  const { request, facts } = read;
  let groupCampers = 0;
  let groupStaff = 0;
  let roomCampers = 0;
  for (const e of earlier) {
    if (e.current?.groupId === request.groupId) {
      if (e.current.role === 'camper') {
        groupCampers -= 1;
      } else {
        groupStaff -= 1;
      }
    }
    if (e.current?.roomId === request.roomId && e.current.role === 'camper') {
      roomCampers -= 1;
    }
    if (e.request.groupId === request.groupId) {
      if (e.request.role === 'camper') {
        groupCampers += 1;
      } else {
        groupStaff += 1;
      }
    }
    if (e.request.roomId === request.roomId && e.request.role === 'camper') {
      roomCampers += 1;
    }
  }
  if (groupCampers === 0 && groupStaff === 0 && roomCampers === 0) {
    return facts;
  }

  return {
    ...facts,
    group: { ...facts.group, campers: facts.group.campers + groupCampers, staff: facts.group.staff + groupStaff },
    room: { ...facts.room, campers: facts.room.campers + roomCampers },
  };
}
