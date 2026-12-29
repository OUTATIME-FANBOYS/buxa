'use server';

import { revalidatePath } from 'next/cache';
import { RemoveMemberInputSchema } from '@buxa/contracts';
import { ROUTES } from '@buxa/shared/config/routes';
import { failure, parseInput, success, text, type ActionState } from '@buxa/shared';
import { getRuntime } from '../../shared/runtime';
import { isHttpError } from '../../shared/http/errors';
import { findCampContext } from './campContext';
import { expectedCampFailure } from './failures';

/**
 * Team access: take one person out of the camp. The service checks members:remove, that it is not yourself and that an owner stays;
 * the database checks them again.
 */
export async function removeMemberAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const context = await findCampContext();
  if (!context) {
    return failure('Choose a camp first.');
  }
  const parsed = parseInput(RemoveMemberInputSchema, { userId: text(form, 'userId') });
  if (!parsed.ok) {
    return parsed.state;
  }

  try {
    await getRuntime().services.orgs.removeMember(context.actor, parsed.data.userId);
  } catch (error) {
    // Here 409 is the last-owner rule, not a taken address, so its own words are shown.
    if (isHttpError(error) && error.statusCode === 409) {
      return failure(error.message);
    }

    return expectedCampFailure(error, 'Could not remove this person.');
  }

  revalidatePath(ROUTES.members);

  return success('Removed from the camp.');
}
