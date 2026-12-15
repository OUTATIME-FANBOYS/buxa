/**
 * Auto-place: suggests a group and a room for each unplaced camper. It only proposes. Every suggestion is checked again by the same
 * placement rules the server runs (capacity, age, ratio, room use) before anyone is placed, so this module never decides anything.
 *
 * Choosing a group: among the groups the camper's age fits, take the one with the most space left, then by name, so the
 * suggestion is stable. Choosing a room: the room the group last used when it still has space, otherwise the first room by name
 * that has space. Counts move as the plan grows, so a plan never suggests more campers than a group or room can hold.
 */

export interface PlannableGroup {
  id: string;
  name: string;
  capacity: number;
  /** Campers already placed in the group. */
  campers: number;
  /** The room the group last used, or null. */
  lastRoomId: string | null;
}

export interface PlannableRoom {
  id: string;
  name: string;
  capacity: number;
  /** Campers already placed in the room this session. */
  campers: number;
}

export interface PlannableCamper {
  personId: string;
  /** The groups whose age range this camper's age fits, as computed by the server. */
  fittingGroupIds: readonly string[];
}

export interface PlannedPlacement {
  personId: string;
  /** Null when no group the camper's age fits has space. */
  groupId: string | null;
  /** Null when the group has no room with space, or there is no group. */
  roomId: string | null;
}

/**
 * The plan for every camper, in the order given. Each suggestion is the best fit available when that camper is reached: a group
 * that fills up here is not suggested to later campers.
 */
export function planAutoPlacement(
  campers: readonly PlannableCamper[],
  groups: readonly PlannableGroup[],
  rooms: readonly PlannableRoom[],
): PlannedPlacement[] {
  const groupLoad = new Map(groups.map(g => [g.id, g.campers]));
  const roomLoad = new Map(rooms.map(r => [r.id, r.campers]));

  return campers.map(camper => {
    const group = bestGroup(camper.fittingGroupIds, groups, groupLoad);
    if (group === null) {
      return { personId: camper.personId, groupId: null, roomId: null };
    }
    const room = bestRoom(group, rooms, roomLoad);
    if (room !== null) {
      roomLoad.set(room.id, (roomLoad.get(room.id) ?? 0) + 1);
    }
    groupLoad.set(group.id, (groupLoad.get(group.id) ?? 0) + 1);

    return { personId: camper.personId, groupId: group.id, roomId: room?.id ?? null };
  });
}

function bestGroup(
  fittingGroupIds: readonly string[],
  groups: readonly PlannableGroup[],
  load: ReadonlyMap<string, number>,
): PlannableGroup | null {
  const candidates = groups
    .filter(g => fittingGroupIds.includes(g.id))
    .filter(g => (load.get(g.id) ?? 0) < g.capacity)
    .map(g => ({ group: g, space: g.capacity - (load.get(g.id) ?? 0) }));
  candidates.sort(
    (a, b) => b.space - a.space || a.group.name.localeCompare(b.group.name) || a.group.id.localeCompare(b.group.id),
  );

  return candidates[0]?.group ?? null;
}

function bestRoom(
  group: PlannableGroup,
  rooms: readonly PlannableRoom[],
  load: ReadonlyMap<string, number>,
): PlannableRoom | null {
  const hasSpace = (room: PlannableRoom): boolean => (load.get(room.id) ?? 0) < room.capacity;
  const last = rooms.find(r => r.id === group.lastRoomId);
  if (last && hasSpace(last)) {
    return last;
  }
  const byName = [...rooms].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  return byName.find(hasSpace) ?? null;
}
