import { isUuid, type Actor } from '@buxa/domain';
import type { ActionOutcome } from '@buxa/shared';
import { currentActor } from '../../admin/people/camp';
import { BAD_ID, kanbanFailure, NO_CAMP } from './failures';

/**
 * The shape every staff board action shares: check the ids in the path are UUIDs, find the actor for the camp the person works in,
 * call one service method, and map the failures to outcomes (see failures.ts). The service does the permission check and the input
 * validation, so a viewer's refusal comes back as `forbidden` before anything is stored.
 */
export async function runKanbanAction<R>(
  ids: readonly string[],
  call: (actor: Actor) => Promise<R>,
): Promise<ActionOutcome<R>> {
  if (!ids.every(isUuid)) {
    return { kind: 'invalid', message: BAD_ID };
  }
  const actor = await currentActor();
  if (!actor) {
    return { kind: 'forbidden', message: NO_CAMP };
  }
  try {
    return { kind: 'ok', value: await call(actor) };
  } catch (error) {
    return kanbanFailure(error);
  }
}
