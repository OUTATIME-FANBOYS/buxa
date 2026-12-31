'use server';

import { revalidatePath } from 'next/cache';
import { isUuid } from '@buxa/domain';
import { groupsPath } from '@buxa/shared/config/routes';
import { failure, field, groupForm, roomForm, success, type ActionState } from '@buxa/shared';
import type { GroupInput, RoomInput } from '@buxa/contracts';
import { getRuntime } from '../../shared/runtime';
import { currentActor } from '../common/camp';
import { MAX_SET_UP_ROWS } from '../common/listLimits';
import { expectedFailure, NO_CAMP, gone } from '../common/failures';

/** The fields of one group row on the set-up form. Rows are posted as repeated fields, one value per row, in the same order. */
const ROW_FIELDS = ['name', 'capacity', 'ratioCampers', 'ageMin', 'ageMax'] as const;

/** The location a room gets when set-up creates it. The rooms page changes it; set-up does not ask for it. */
const SET_UP_ROOM_LOCATION = 'To be set';

/**
 * Creates the groups of a first-time set-up in one go, and the rooms its rows name. Every row is checked before anything is created,
 * so a row with a problem creates nothing and the form names the row. A room name that the session already has is used as it is; a
 * new one is created once, with the capacity of the first group that names it. Creation then runs in order; if the service refuses a
 * row partway through, what was already created stays and the message names it, so staff can finish the rest by hand. Every creation
 * is audited by the service.
 */
export async function setUpGroupsAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const actor = await currentActor();
  if (!actor) {
    return failure(NO_CAMP);
  }
  const sessionId = field(form, 'sessionId');
  if (!isUuid(sessionId)) {
    return gone('session');
  }

  const rowCount = form.getAll('name').length;
  if (rowCount === 0) {
    return failure('Add at least one group.');
  }
  if (rowCount > MAX_SET_UP_ROWS) {
    return failure(`Set up at most ${MAX_SET_UP_ROWS} groups at a time.`);
  }

  const rows = readRows(form, rowCount);
  const groups: GroupInput[] = [];
  const newRooms = new Map<string, RoomInput>();
  const services = getRuntime().services.groups;

  const existing = await services.listRooms(actor, sessionId);
  if (!existing.ok) {
    return failure(existing.failure.message);
  }
  const knownRooms = new Set(existing.value.map(room => room.name.trim().toLowerCase()));

  for (const [index, row] of rows.entries()) {
    const parsed = groupForm(row.group);
    if (!parsed.ok) {
      return failure(`Group ${index + 1}: ${firstProblem(parsed.state)}`);
    }
    groups.push(parsed.data);

    const roomName = row.room.trim();
    if (roomName === '') {
      continue;
    }
    const key = roomName.toLowerCase();
    if (knownRooms.has(key) || newRooms.has(key)) {
      continue;
    }
    const roomParsed = roomForm(roomFormData(roomName, parsed.data.capacity));
    if (!roomParsed.ok) {
      return failure(`Room for group ${index + 1}: ${firstProblem(roomParsed.state)}`);
    }
    newRooms.set(key, roomParsed.data);
  }

  const created: string[] = [];
  try {
    for (const input of newRooms.values()) {
      const outcome = await services.createRoom(actor, sessionId, input);
      if (!outcome.ok) {
        return refused(`Could not create room ${input.name}: ${outcome.failure.message}`, created, sessionId);
      }
      created.push(`room ${input.name}`);
    }
    for (const input of groups) {
      const outcome = await services.createGroup(actor, sessionId, input);
      if (!outcome.ok) {
        return refused(`Could not create ${input.name}: ${outcome.failure.message}`, created, sessionId);
      }
      created.push(input.name);
    }
  } catch (error) {
    revalidatePath(groupsPath(sessionId));

    return expectedFailure(error, 'Could not set up the groups.');
  }

  revalidatePath(groupsPath(sessionId));

  return success(summary(groups.length, newRooms.size));
}

/** The posted rows, one object per row: the group fields and the room name for that row. */
function readRows(form: FormData, rowCount: number) {
  const rows: { group: FormData; room: string }[] = [];
  for (let index = 0; index < rowCount; index += 1) {
    const group = new FormData();
    for (const key of ROW_FIELDS) {
      const value = form.getAll(key)[index];
      group.set(key, typeof value === 'string' ? value : '');
    }
    const room = form.getAll('room')[index];
    rows.push({ group, room: typeof room === 'string' ? room : '' });
  }

  return rows;
}

/** The form data that roomForm reads, for a room created by set-up. */
function roomFormData(name: string, capacity: number): FormData {
  const data = new FormData();
  data.set('name', name);
  data.set('location', SET_UP_ROOM_LOCATION);
  data.set('capacity', String(capacity));

  return data;
}

/** A refusal part way through: the message, and what was already created, so the person can finish by hand. */
function refused(message: string, created: readonly string[], sessionId: string): ActionState {
  revalidatePath(groupsPath(sessionId));

  return failure(created.length > 0 ? `${message} Created so far: ${created.join(', ')}.` : message);
}

/** "Created 3 groups and 1 room.", with the parts that apply. */
function summary(groupCount: number, roomCount: number): string {
  const groupsText = groupCount === 1 ? '1 group' : `${groupCount} groups`;
  if (roomCount === 0) {
    return `Created ${groupsText}.`;
  }
  const roomsText = roomCount === 1 ? '1 room' : `${roomCount} rooms`;

  return `Created ${groupsText} and ${roomsText}.`;
}

/** The first message a parsed form reports, for a row that could not be read. */
function firstProblem(state: ActionState): string {
  if (state.status !== 'error') {
    return 'Check this row.';
  }
  const first = state.fieldErrors ? Object.values(state.fieldErrors)[0] : undefined;

  return first ?? state.message ?? 'Check this row.';
}
