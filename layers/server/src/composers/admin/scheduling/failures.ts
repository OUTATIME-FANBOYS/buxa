import type { ActionState, BookingState } from '@buxa/shared';
import { expectedFailure } from '../people/failures';

const BOOKING_FALLBACK = 'Could not save the booking.';

/** A form problem found before the service runs, as the booking form's state. */
export function bookingInvalid(state: ActionState): BookingState {
  return state.status === 'error'
    ? { status: 'error', message: state.message, fieldErrors: state.fieldErrors }
    : { status: 'error', message: BOOKING_FALLBACK };
}

/** An error the service threw, as the booking form's state. Only the expected ones (4xx) reach the form; anything else is rethrown. */
export function bookingRefusal(error: unknown): BookingState {
  const state = expectedFailure(error, BOOKING_FALLBACK);

  return { status: 'error', message: state.status === 'error' ? state.message : BOOKING_FALLBACK };
}
