'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isUuid } from '@buxa/domain';
import { ROUTES } from '@buxa/shared/config/routes';
import { failure, type ActionState } from '@buxa/shared';
import { getRuntime } from '../../shared/runtime';
import { currentActor } from '../common/camp';
import { expectedFailure, NO_CAMP } from '../common/failures';

/**
 * Archive a person: hidden from search, their badge is revoked. Checked-in people cannot be archived (the service answers 409 and
 * the reason is shown). Needs people:delete. Success leaves the page for the list.
 */
export async function archivePersonAction(personId: string): Promise<ActionState> {
  const actor = await currentActor();
  if (!actor) {
    return failure(NO_CAMP);
  }
  if (!isUuid(personId)) {
    return failure('That person is not valid.');
  }

  try {
    await getRuntime().services.people.archive(actor, personId);
  } catch (error) {
    return expectedFailure(error, 'Could not archive this person.');
  }

  revalidatePath(ROUTES.people);
  redirect(ROUTES.people); // throws; kept outside the try
}
