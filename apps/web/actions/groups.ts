'use server';

import { assignAction as assignActionImpl } from '@buxa/server/composers/operations/groups/assignAction';
import { saveGroupAction as saveGroupActionImpl } from '@buxa/server/composers/operations/groups/saveGroupAction';
import { saveRoomAction as saveRoomActionImpl } from '@buxa/server/composers/operations/groups/saveRoomAction';
import { setUpGroupsAction as setUpGroupsActionImpl } from '@buxa/server/composers/operations/groups/setUpGroupsAction';
import { deleteGroupAction as deleteGroupActionImpl } from '@buxa/server/composers/operations/groups/deleteGroupAction';
import { deleteRoomAction as deleteRoomActionImpl } from '@buxa/server/composers/operations/groups/deleteRoomAction';
import { previewPlacementAction as previewPlacementActionImpl } from '@buxa/server/composers/operations/groups/previewPlacementAction';
import { unassignAction as unassignActionImpl } from '@buxa/server/composers/operations/groups/unassignAction';
import {
  applyAutoPlacementAction as applyAutoPlacementActionImpl,
  suggestAutoPlacementAction as suggestAutoPlacementActionImpl,
} from '@buxa/server/composers/operations/groups/autoPlaceAction';

// Server action wrappers for the groups, rooms and assign screens. Client components import this module, never @buxa/server. Next.js
// allows only async functions to be exported from a 'use server' file, so each action is wrapped rather than re-exported.

export async function saveGroupAction(...args: Parameters<typeof saveGroupActionImpl>) {
  return saveGroupActionImpl(...args);
}

export async function saveRoomAction(...args: Parameters<typeof saveRoomActionImpl>) {
  return saveRoomActionImpl(...args);
}

export async function setUpGroupsAction(...args: Parameters<typeof setUpGroupsActionImpl>) {
  return setUpGroupsActionImpl(...args);
}

export async function deleteGroupAction(...args: Parameters<typeof deleteGroupActionImpl>) {
  return deleteGroupActionImpl(...args);
}

export async function deleteRoomAction(...args: Parameters<typeof deleteRoomActionImpl>) {
  return deleteRoomActionImpl(...args);
}

export async function assignAction(...args: Parameters<typeof assignActionImpl>) {
  return assignActionImpl(...args);
}

export async function previewPlacementAction(...args: Parameters<typeof previewPlacementActionImpl>) {
  return previewPlacementActionImpl(...args);
}

export async function unassignAction(...args: Parameters<typeof unassignActionImpl>) {
  return unassignActionImpl(...args);
}

export async function suggestAutoPlacementAction(...args: Parameters<typeof suggestAutoPlacementActionImpl>) {
  return suggestAutoPlacementActionImpl(...args);
}

export async function applyAutoPlacementAction(...args: Parameters<typeof applyAutoPlacementActionImpl>) {
  return applyAutoPlacementActionImpl(...args);
}
