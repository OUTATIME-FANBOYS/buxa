import type { CapacityConflict, RuleViolation } from '@buxa/domain';

/*
 * Domain errors for pools, bookings and rules. Adapters throw these; the service maps them to outcomes.
 * Recognised by `kind`, never `instanceof`, because Next.js can load a module more than once (see server/http/errors.ts).
 */

export class PoolNotFoundError extends Error {
  readonly kind = 'pool-not-found';
  constructor() {
    super('Resource not found');
    this.name = 'PoolNotFoundError';
  }
}

export class RuleNotFoundError extends Error {
  readonly kind = 'rule-not-found';
  constructor() {
    super('Rule not found');
    this.name = 'RuleNotFoundError';
  }
}

export class PersonNotFoundError extends Error {
  readonly kind = 'person-not-found';
  constructor() {
    super('Person not found');
    this.name = 'PersonNotFoundError';
  }
}

/** The pool would need more units than it holds in some span. Nothing is written. */
export class BookingConflictError extends Error {
  readonly kind = 'booking-conflict';
  constructor(readonly conflicts: readonly CapacityConflict[]) {
    super('The resource is fully booked for that time');
    this.name = 'BookingConflictError';
  }
}

/** The booking breaks a camp rule and no reason was given. Nothing is written. */
export class BookingRefusedError extends Error {
  readonly kind = 'booking-refused';
  constructor(readonly violations: readonly RuleViolation[]) {
    super('The booking breaks a camp rule');
    this.name = 'BookingRefusedError';
  }
}

/** True when the error carries this marker. Markers, not instanceof, so a module loaded twice still recognises its errors. */
export function isSchedulingError(error: unknown, kind: string): boolean {
  return typeof error === 'object' && error !== null && 'kind' in error && error.kind === kind;
}

export const isPoolNotFound = (e: unknown): e is PoolNotFoundError => isSchedulingError(e, 'pool-not-found');
export const isRuleNotFound = (e: unknown): e is RuleNotFoundError => isSchedulingError(e, 'rule-not-found');
export const isPersonNotFound = (e: unknown): e is PersonNotFoundError => isSchedulingError(e, 'person-not-found');
export const isBookingConflict = (e: unknown): e is BookingConflictError => isSchedulingError(e, 'booking-conflict');
export const isBookingRefused = (e: unknown): e is BookingRefusedError => isSchedulingError(e, 'booking-refused');
