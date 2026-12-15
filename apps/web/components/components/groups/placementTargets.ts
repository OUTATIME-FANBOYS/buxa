import type { Group, Room } from '@buxa/contracts';

/** A camper as the board sees them: the groups their age fits, in no particular order. */
export interface TargetCamper {
  id: string;
  fittingGroupIds: readonly string[];
}

/** Places a group still has free. A group can be over capacity, and then it has none. */
export function freePlaces(group: Pick<Group, 'capacity' | 'campers'>): number {
  return Math.max(group.capacity - group.campers, 0);
}

/**
 * The group a camper should go to: the fitting group with the most free places, then by name, then by id. Null when no group
 * fits their age. This is the one suggestion the board shows, so the row pill, the bulk action and the dialogs agree.
 */
export function suggestedGroup(camper: TargetCamper, groups: readonly Group[]): Group | null {
  const fitting = groups.filter(g => camper.fittingGroupIds.includes(g.id));
  const ranked = [...fitting].sort(
    (a, b) => freePlaces(b) - freePlaces(a) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );

  return ranked[0] ?? null;
}

/**
 * The group most of the chosen campers suggest. Ties go to the earlier group in `groups`, so the answer is stable. Null when none of
 * them has a suggestion.
 */
export function commonTarget(campers: readonly TargetCamper[], groups: readonly Group[]): Group | null {
  const votes = new Map<string, number>();
  for (const camper of campers) {
    const group = suggestedGroup(camper, groups);
    if (group) {
      votes.set(group.id, (votes.get(group.id) ?? 0) + 1);
    }
  }
  let best: Group | null = null;
  let bestVotes = 0;
  for (const group of groups) {
    const count = votes.get(group.id) ?? 0;
    if (count > bestVotes) {
      best = group;
      bestVotes = count;
    }
  }

  return best;
}

/** The room a placement in this group uses by default: the room of its last placement, else the first room. Null with no rooms. */
export function roomFor(group: Pick<Group, 'lastRoomId'>, rooms: readonly Room[]): Room | null {
  return rooms.find(r => r.id === group.lastRoomId) ?? rooms[0] ?? null;
}
