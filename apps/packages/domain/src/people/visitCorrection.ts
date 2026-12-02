/**
 * Correcting a closed visit's times (an admin's fix, with a written reason). Pure: the service gathers the facts and acts on the
 * answer. Who may correct is not decided here: the service asserts `attendance:override` before it asks.
 */

export const CORRECTION_REASON_MAX = 500;
/** A correction may not put a time further ahead than this. A few minutes covers a clock that runs slightly fast. */
export const CORRECTION_FUTURE_GRACE_MS = 5 * 60 * 1000;

export type VisitCorrectionRefusal =
  'reason_required' | 'reason_too_long' | 'invalid_time' | 'check_out_before_check_in' | 'in_future';

export type VisitCorrectionDecision =
  { kind: 'allow'; reason: string } | { kind: 'refuse'; reason: VisitCorrectionRefusal };

export interface VisitCorrectionFacts {
  /** The new check-in and check-out instants (ISO strings). A correction always sets both: the visit is closed. */
  checkedInAt: string;
  checkedOutAt: string;
  reason: string;
  now: Date;
}

/** The correction rule: a reason of 1 to 500 characters after trimming, and two real times, check-out after check-in, not ahead of now. */
export function decideVisitCorrection(f: VisitCorrectionFacts): VisitCorrectionDecision {
  const reason = f.reason.trim();
  if (reason === '') {
    return { kind: 'refuse', reason: 'reason_required' };
  }
  if (reason.length > CORRECTION_REASON_MAX) {
    return { kind: 'refuse', reason: 'reason_too_long' };
  }
  const inMs = Date.parse(f.checkedInAt);
  const outMs = Date.parse(f.checkedOutAt);
  if (Number.isNaN(inMs) || Number.isNaN(outMs)) {
    return { kind: 'refuse', reason: 'invalid_time' };
  }
  if (outMs <= inMs) {
    return { kind: 'refuse', reason: 'check_out_before_check_in' };
  }
  const latest = f.now.getTime() + CORRECTION_FUTURE_GRACE_MS;
  if (inMs > latest || outMs > latest) {
    return { kind: 'refuse', reason: 'in_future' };
  }

  return { kind: 'allow', reason };
}
