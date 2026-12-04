import type { RuleViolation } from '@buxa/domain';
import type { ConflictReport } from '@buxa/contracts';
import type { FieldErrors } from '../actionState';

/*
 * What the booking form shows after a save. Each status is a different thing to show, so they are one discriminated union rather
 * than flags. The server returns the clash spans and the broken rules; the form names the bookings from the list it already has.
 */

export type BookingState =
  | { status: 'idle' }
  | { status: 'saved'; message: string }
  | { status: 'error'; message: string; fieldErrors?: FieldErrors }
  /** The pool would be over its units in some span. Nothing was saved. */
  | { status: 'full'; message: string; clashes: ConflictReport[] }
  /** The booking breaks a camp rule and needs a reason before it is saved. Nothing was saved. */
  | { status: 'rule-break'; message: string; violations: RuleViolation[]; fieldErrors?: FieldErrors };

export const idleBooking: BookingState = { status: 'idle' };
