'use server';

import { revalidatePath } from 'next/cache';
import { ROUTES } from '@buxa/shared/config/routes';
import { failure, resourceFormInput, success, type ActionState } from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import { currentActor } from '../people/camp';
import { expectedFailure, NO_CAMP } from '../people/failures';

/** Add a resource (a pool of identical units). Owner and admin only: the service checks scheduling:manage before anything is written. */
export async function createPoolAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const actor = await currentActor();
  if (!actor) {
    return failure(NO_CAMP);
  }
  const parsed = resourceFormInput(form);
  if (!parsed.ok) {
    return parsed.state;
  }
  try {
    await getRuntime().services.scheduling.createPool(actor, parsed.data);
  } catch (error) {
    return expectedFailure(error, 'Could not add the resource.');
  }
  revalidatePath(ROUTES.resources);

  return success('Resource added.');
}
