/**
 * Session rules for registration (issue #459, owner decisions). A session is the camp run ("Winter Camp for 5 to 12 year olds"); its
 * price and age range sit on the session, and its classes sit inside it. Pure: the service passes the facts in, the rule answers.
 *
 * 1. The price is on the session, and a child pays it once per session, however many classes the session has.
 * 2. A child may buy a session only if they fit its age range.
 * 3. A child takes one class in a session (one enrolment per child per session). A class with a free seat enrols the child; a full
 *    class puts them on the waitlist.
 */

import { checkAge, type AgeRange } from '../classes/ageRange';
import { overlaps, type Span } from '../classes/interval';
import type { LocalDate } from '../people/localDate';

export interface SessionEligibilityFacts {
  /** The child's date of birth, or null when People has none. */
  dateOfBirth: LocalDate | null;
  /** The camp-local day the session starts; the age is taken on this day. */
  sessionDay: LocalDate;
  /** The session's age range, or null when the session sets none (anyone may buy it). */
  ageRange: AgeRange | null;
}

export type SessionEligibility =
  | { kind: 'eligible'; age: number | null }
  | { kind: 'refuse'; reason: 'age_unknown' }
  | { kind: 'refuse'; reason: 'age_out_of_range'; age: number; range: AgeRange };

/** Decision 2: the child fits the session's age range on the day it starts. A session with no range takes any child. */
export function decideSessionEligibility(facts: SessionEligibilityFacts): SessionEligibility {
  if (facts.ageRange === null) {
    return { kind: 'eligible', age: null };
  }
  if (facts.dateOfBirth === null) {
    return { kind: 'refuse', reason: 'age_unknown' };
  }
  const check = checkAge(facts.dateOfBirth, facts.sessionDay, facts.ageRange);

  return check.ok
    ? { kind: 'eligible', age: check.age }
    : { kind: 'refuse', reason: 'age_out_of_range', age: check.age, range: check.range };
}

/** Decision 1: one live purchase per child per session. A second one is refused, so the price is never charged twice. */
export type SessionPurchaseDecision = { allow: true } | { allow: false; reason: 'already_purchased' };

export function decideSessionPurchase(facts: { alreadyPurchased: boolean }): SessionPurchaseDecision {
  return facts.alreadyPurchased ? { allow: false, reason: 'already_purchased' } : { allow: true };
}

/** One class of a session as placement sees it: its times, its camp size and how many seats are taken (enrolled campers only). */
export interface SessionClassSlot extends Span {
  classId: string;
  capacity: number;
  seatsTaken: number;
  /** The class's active days (a class is a series of days). Empty when none is listed: the anchor span is then the only day. */
  occurrences?: readonly Span[];
}

/** The days a class takes a place on: its active days, or its anchor span when it lists none. */
function slotDays(slot: SessionClassSlot): readonly Span[] {
  return slot.occurrences && slot.occurrences.length > 0 ? slot.occurrences : [slot];
}

export type Placement =
  | { kind: 'enrol'; classId: string }
  | { kind: 'waitlist'; classId: string }
  | { kind: 'none'; reason: 'no_classes' | 'every_class_clashes' };

/**
 * Decision 3: place a child in one class of a session. The first class (earliest start, then id) with a free seat enrols the child.
 * When every eligible class is full, the child is waitlisted on the first of them. Classes that clash with a time the child already
 * holds in the camp (`busy`) are skipped, so a placement never double-books the child. Pure: no clock, no database.
 */
export function placeInSession(classes: readonly SessionClassSlot[], busy: readonly Span[] = []): Placement {
  if (classes.length === 0) {
    return { kind: 'none', reason: 'no_classes' };
  }
  const ordered = [...classes].sort(
    (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.classId.localeCompare(b.classId),
  );
  const free = ordered.filter(c => !slotDays(c).some(day => busy.some(b => overlaps(day, b))));
  if (free.length === 0) {
    return { kind: 'none', reason: 'every_class_clashes' };
  }
  const seat = free.find(c => c.seatsTaken < c.capacity);

  return seat ? { kind: 'enrol', classId: seat.classId } : { kind: 'waitlist', classId: free[0].classId };
}

/** One child's choice of class in a registration, with the session the class belongs to. */
export interface SessionChoice {
  camperId: string;
  sessionId: string;
  classId: string;
}

export type OneClassDecision =
  | { allow: true }
  | {
      allow: false;
      reason: 'one_class_per_session';
      camperId: string;
      sessionId: string;
      first: string;
      second: string;
    };

/**
 * One enrolment per child per session: a child may not take two classes of the same session in one registration. Two classes of
 * different children, or of different sessions, never clash here.
 */
export function decideOneClassPerSession(choices: readonly SessionChoice[]): OneClassDecision {
  const seen = new Map<string, string>();
  for (const choice of choices) {
    const key = `${choice.camperId}|${choice.sessionId}`;
    const earlier = seen.get(key);
    if (earlier !== undefined && earlier !== choice.classId) {
      return {
        allow: false,
        reason: 'one_class_per_session',
        camperId: choice.camperId,
        sessionId: choice.sessionId,
        first: earlier,
        second: choice.classId,
      };
    }
    seen.set(key, choice.classId);
  }

  return { allow: true };
}

/** The price a purchase records: the session's price at the time of registration, or null when the session has none. */
export interface SessionPrice {
  priceMinor: number;
  priceCurrency: string;
}
