import type { AssignRole } from './assignment';
import { isUuid } from '../ids';

/** A group as the roster reads it: its id and name. */
export interface RosterGroupSource {
  id: string;
  name: string;
}

/** A room as the roster reads it: its id and name. */
export interface RosterRoomSource {
  id: string;
  name: string;
}

/** One placement in the session: a person, their role, and the group and room they are placed in. */
export interface RosterPlacementSource {
  personId: string;
  personName: string;
  role: AssignRole;
  groupId: string;
  roomId: string;
}

export interface RosterMember {
  personId: string;
  name: string;
  role: AssignRole;
}

export interface RosterRoom {
  id: string;
  name: string;
  /** The people placed in this room for this group, sorted by name. */
  members: RosterMember[];
}

export interface RosterGroup {
  id: string;
  name: string;
  /** The rooms this group uses, sorted by name. Only rooms with someone placed in them appear. */
  rooms: RosterRoom[];
}

/** A session's roster: the groups with people in them, each with its rooms and members. */
export interface Roster {
  groups: RosterGroup[];
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Names in a stable order: by name, then by id so two people with the same name keep a fixed place. */
function byName(a: { name: string; id: string }, b: { name: string; id: string }): number {
  return collator.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * Builds a session's roster from its groups, rooms and placements. Groups sort by name, then each group's rooms by name, then each
 * room's members by name. A group or room with nobody placed in it is left out; a placement that names an unknown group or room is
 * skipped. Pure: the screens and the exports both build the roster here, so they show the same people.
 */
export function buildRoster(
  groups: readonly RosterGroupSource[],
  rooms: readonly RosterRoomSource[],
  placements: readonly RosterPlacementSource[],
): Roster {
  const groupById = new Map(groups.map(group => [group.id, group]));
  const roomById = new Map(rooms.map(room => [room.id, room]));
  const groupsOut = new Map<string, RosterGroup>();
  const roomsOut = new Map<string, RosterRoom>();

  for (const placement of placements) {
    const group = groupById.get(placement.groupId);
    const room = roomById.get(placement.roomId);
    if (!group || !room) {
      continue;
    }
    const roomKey = `${group.id}\u0000${room.id}`;
    let rosterRoom = roomsOut.get(roomKey);
    if (!rosterRoom) {
      rosterRoom = { id: room.id, name: room.name, members: [] };
      roomsOut.set(roomKey, rosterRoom);
      const rosterGroup = groupsOut.get(group.id) ?? { id: group.id, name: group.name, rooms: [] };
      groupsOut.set(group.id, rosterGroup);
      rosterGroup.rooms.push(rosterRoom);
    }
    rosterRoom.members.push({ personId: placement.personId, name: placement.personName, role: placement.role });
  }

  const sortedGroups = [...groupsOut.values()].sort(byName);
  for (const group of sortedGroups) {
    group.rooms.sort(byName);
    for (const room of group.rooms) {
      room.members.sort((a, b) => byName({ name: a.name, id: a.personId }, { name: b.name, id: b.personId }));
    }
  }

  return { groups: sortedGroups };
}

/**
 * Which part of a session's roster a print or export shows: the whole session, one group, or one room. A group or room id that is
 * not a UUID falls back to the whole session, so a hand-edited link never shows someone else's data (the session is still checked).
 */
export type RosterScope = { kind: 'session' } | { kind: 'group'; groupId: string } | { kind: 'room'; roomId: string };

/** Reads a scope from URL query values: `?group=<id>` or `?room=<id>`, otherwise the whole session. */
export function parseRosterScope(query: { group?: string; room?: string }): RosterScope {
  if (isUuid(query.group)) {
    return { kind: 'group', groupId: query.group };
  }
  if (isUuid(query.room)) {
    return { kind: 'room', roomId: query.room };
  }

  return { kind: 'session' };
}

/** The query string that names a scope (empty for the whole session), so a link and its parser agree. */
export function rosterScopeQuery(scope: RosterScope): string {
  switch (scope.kind) {
    case 'session':
      return '';
    case 'group':
      return `?group=${scope.groupId}`;
    case 'room':
      return `?room=${scope.roomId}`;
  }
}

/** The part of a roster a scope keeps. A group with nothing left in it is dropped, so a room scope shows only its own group. */
export function narrowRoster(roster: Roster, scope: RosterScope): Roster {
  switch (scope.kind) {
    case 'session':
      return roster;
    case 'group':
      return { groups: roster.groups.filter(group => group.id === scope.groupId) };
    case 'room':
      return {
        groups: roster.groups
          .map(group => ({ ...group, rooms: group.rooms.filter(room => room.id === scope.roomId) }))
          .filter(group => group.rooms.length > 0),
      };
  }
}
