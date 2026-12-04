'use server';

import { revalidatePath } from 'next/cache';
import { isUuid } from '@buxa/domain';
import { ROUTES } from '@buxa/shared/config/routes';
import { failure, field, resourceFormInput, success, type ActionState } from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import { currentActor } from '../people/camp';
import { expectedFailure, NO_CAMP } from '../people/failures';

/** Change a resource's name, units or notes. The id comes from a hidden field. Owner and admin only (scheduling:manage). */
export async function updatePoolAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const actor = await currentActor();
  if (!actor) {
    return failure(NO_CAMP);
  }
  const poolId = field(form, 'id');
  if (!isUuid(poolId)) {
    return failure('Resource not found.');
  }
  const parsed = resourceFormInput(form);
  if (!parsed.ok) {
    return parsed.state;
  }
  try {
    await getRuntime().services.scheduling.updatePool(actor, poolId, parsed.data);
  } catch (error) {
    return expectedFailure(error, 'Could not save the resource.');
  }
  revalidatePath(ROUTES.resources);

  return success('Resource saved.');
}
