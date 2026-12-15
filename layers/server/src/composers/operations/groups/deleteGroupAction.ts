'use server';

import { revalidatePath } from 'next/cache';
import { isUuid } from '@buxa/domain';
import { groupsPath } from '@buxa/shared/config/routes';
import { failure, field, success, type ActionState } from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import { currentActor } from '../../admin/people/camp';
import { expectedFailure, NO_CAMP } from '../../admin/people/failures';

/**
 * Deletes a group from a session. The service refuses a group that any placement refers to (now or before), and the message says so,
 * so the page keeps the group. Every deletion is audited by the service.
 */
export async function deleteGroupAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const actor = await currentActor();
  if (!actor) {
    return failure(NO_CAMP);
  }
  const sessionId = field(form, 'sessionId');
  const groupId = field(form, 'groupId');
  if (!isUuid(sessionId) || !isUuid(groupId)) {
    return failure('That group no longer exists.');
  }

  try {
    const outcome = await getRuntime().services.groups.deleteGroup(actor, groupId);
    if (!outcome.ok) {
      return failure(outcome.failure.message);
    }
  } catch (error) {
    return expectedFailure(error, 'Could not delete the group.');
  }

  revalidatePath(groupsPath(sessionId));

  return success('Group deleted.');
}
