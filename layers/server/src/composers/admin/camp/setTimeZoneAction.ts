'use server';

import { revalidatePath } from 'next/cache';
import { TimeZoneInputSchema } from '@buxa/contracts';
import { ROUTES } from '@buxa/shared/config/routes';
import { failure, success, type ActionState } from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import { isHttpError } from '../../../shared/http/errors';
import { requireSession, toActor } from '../../../shared/session';
import { expectedCampFailure, membershipOf } from './failures';
import { parseInput, text } from '@buxa/shared';

/**
 * Sets the camp's time zone (org:update: owner and admin). The camp id comes from the form but is checked against the person's
 * memberships. A zone the runtime does not list is refused with a field message. Stored times do not change.
 */
export async function setTimeZoneAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireSession();
  const camp = membershipOf(session, text(form, 'campId'));
  if (!camp) {
    return failure('You are not a member of that camp.');
  }
  const parsed = parseInput(TimeZoneInputSchema, { timezone: text(form, 'timezone') });
  if (!parsed.ok) {
    return parsed.state;
  }

  try {
    await getRuntime().services.orgs.setTimeZone(toActor(session, camp), parsed.data);
  } catch (error) {
    if (isHttpError(error) && error.statusCode === 400) {
      return failure(error.message, { timezone: error.message });
    }

    return expectedCampFailure(error, 'Could not change the time zone.');
  }

  revalidatePath(ROUTES.camp, 'layout');

  return success('Camp time zone saved');
}
