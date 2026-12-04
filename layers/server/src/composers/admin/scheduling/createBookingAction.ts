'use server';

import { revalidatePath } from 'next/cache';
import { ROUTES } from '@buxa/shared/config/routes';
import { bookingFormInput, type BookingState } from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import { currentActor } from '../people/camp';
import { NO_CAMP } from '../people/failures';
import { bookingInvalid, bookingRefusal } from './failures';

/**
 * Book units of a resource for a time. The form's times are camp wall-clock values, read in the camp's zone. The service checks the
 * permission (scheduling:book), the capacity and the camp rules. A booking that breaks a rule is refused until a reason is given;
 * the reason is then saved with it. The client's clash preview is not trusted: this is the decision.
 */
export async function createBookingAction(_previous: BookingState, form: FormData): Promise<BookingState> {
  const actor = await currentActor();
  if (!actor) {
    return { status: 'error', message: NO_CAMP };
  }
  const { timezone } = await getRuntime().services.orgs.getCamp(actor);
  const parsed = bookingFormInput(form, timezone);
  if (!parsed.ok) {
    return bookingInvalid(parsed.state);
  }

  try {
    const outcome = await getRuntime().services.scheduling.createBooking(actor, parsed.data);
    if (outcome.ok) {
      revalidatePath(ROUTES.resourceBookings);

      return { status: 'saved', message: 'Booking saved.' };
    }
    const { failure } = outcome;
    if (failure.reason === 'over-capacity') {
      return { status: 'full', message: failure.message, clashes: failure.conflicts ?? [] };
    }
    if (failure.reason === 'rule-violation') {
      return {
        status: 'rule-break',
        message: failure.message,
        violations: failure.violations ?? [],
        fieldErrors: parsed.data.reason === undefined ? { reason: 'Say why this booking is needed.' } : undefined,
      };
    }

    return { status: 'error', message: failure.message };
  } catch (error) {
    return bookingRefusal(error);
  }
}
