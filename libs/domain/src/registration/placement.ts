/**
 * Automatic placement for a registration (owner decision, PR #464). The family chooses the session and the children; the system
 * chooses the class. This is the one rule the form preview and the server both call, so they cannot disagree.
 *
 * For each child and session, in a stable order (sessions by their first day then id, children by id):
 * 1. A class is eligible when the child's age fits the class's age range on the session's day, the class has a free place, and
 *    the class does not clash with a day the child already holds in the camp or in this registration.
 * 2. The first eligible class in the stable order (start time, then class id) with a free place takes the child.
 * 3. When no eligible class has a free place, the child is waitlisted on the first age-eligible class that does not clash.
 * 4. When no class is age-eligible at all, the child is refused with a clear reason. A child with no date of birth is refused too.
 *
 * Per-class capacity is the real limit. It protects rooms, teachers and ratios.
 * Deferred (not built): a session-level sales cap. It is not a column and not a check here; add it when the owner asks for it.
 * Pure: the repository gathers the facts (seats taken under the row locks, the busy days), and the caller applies the plan.
 */

import { checkAge, type AgeRange } from '../classes/ageRange';
import type { Span } from '../classes/interval';
import { classDatesRefusal } from '../classes/sessionDateFlags';
import type { LocalDate } from '../people/localDate';
import { placeInSession, type SessionClassSlot } from './sessionRules';

/** One class of a session (a series of days) as placement sees it. `seatsTaken` counts enrolled campers and unexpired holds. */
export interface PlacementClass extends Span {
  classId: string;
  className: string;
  /** The class's active days. Empty means the anchor span is the only day. */
  occurrences: readonly Span[];
  ageRange: AgeRange;
  capacity: number;
  seatsTaken: number;
  /** The class is flagged: a day of it is outside its session's dates. A flagged class takes no place (owner decision). */
  datesOutsideSession?: boolean;
}

/** A session of the camp (the camp run, for example "Winter Camp"), with the classes that run inside it. */
export interface PlacementSession {
  sessionId: string;
  sessionName: string;
  /** The camp-local day the session starts (YYYY-MM-DD). Sessions are taken in this order, then by id. Each child's age is on it. */
  sessionDay: LocalDate;
  classes: readonly PlacementClass[];
}

/** A child in the registration, with their date of birth and the days of their places already in the camp (enrolled, waitlisted, held). */
export interface PlacementChild {
  camperId: string;
  dateOfBirth: LocalDate | null;
  busy: readonly Span[];
}

/** The facts placement reads. */
export interface PlacementFacts {
  sessions: readonly PlacementSession[];
  children: readonly PlacementChild[];
}

/** One child's choice of a session in a registration. The class is not chosen by the family. */
export interface PlacementPick {
  camperId: string;
  sessionId: string;
}

/** Why a child could not be placed in a session. */
export type PlacementRefusalReason =
  | 'age_unknown'
  | 'no_age_eligible_class'
  | 'every_class_clashes'
  | 'no_classes'
  | 'dates_outside_session'
  | 'unknown_pick';

export type PlacementOutcome =
  | { kind: 'enrol'; classId: string; className: string }
  | { kind: 'waitlist'; classId: string; className: string }
  | { kind: 'refuse'; reason: PlacementRefusalReason };

/** The plan for one pick, in the order the plan was made (sessions by day, then id; children by id). */
export interface PlannedPlace {
  camperId: string;
  sessionId: string;
  outcome: PlacementOutcome;
}

/** The first day of a session, then its id: the order a registration takes its places in. */
function bySessionOrder(a: PlacementSession, b: PlacementSession): number {
  return a.sessionDay.localeCompare(b.sessionDay) || a.sessionId.localeCompare(b.sessionId);
}

/**
 * Places one child in one session. `seatsTaken` is read from the facts as they stand, so a plan that takes earlier seats in the same
 * registration must update them before it calls this (planRegistration does).
 */
export function placeChildInSession(
  child: { dateOfBirth: LocalDate | null; busy: readonly Span[] },
  session: PlacementSession,
  seatsTaken: (classId: string) => number,
): PlacementOutcome {
  const dateOfBirth = child.dateOfBirth;
  if (dateOfBirth === null) {
    return { kind: 'refuse', reason: 'age_unknown' };
  }
  if (session.classes.length === 0) {
    return { kind: 'refuse', reason: 'no_classes' };
  }
  const open = session.classes.filter(c => !c.datesOutsideSession);
  if (open.length === 0) {
    return { kind: 'refuse', reason: 'dates_outside_session' };
  }
  const eligible = open.filter(c => checkAge(dateOfBirth, session.sessionDay, c.ageRange).ok);
  if (eligible.length === 0) {
    return { kind: 'refuse', reason: 'no_age_eligible_class' };
  }
  const slots: SessionClassSlot[] = eligible.map(c => ({
    classId: c.classId,
    startsAt: c.startsAt,
    endsAt: c.endsAt,
    occurrences: c.occurrences,
    capacity: c.capacity,
    seatsTaken: seatsTaken(c.classId),
  }));
  const placed = placeInSession(slots, child.busy);
  if (placed.kind === 'none') {
    return { kind: 'refuse', reason: 'every_class_clashes' };
  }
  const className = eligible.find(c => c.classId === placed.classId)?.className ?? '';

  return { kind: placed.kind, classId: placed.classId, className };
}

/**
 * Plans every pick of a registration. Each pick is placed in turn, so a seat taken by one child is not given to another, and a day
 * taken by one of a child's places blocks the same child's later picks. Refusals are returned, not thrown: the caller decides whether
 * one refusal stops the whole registration (the submit does; the preview shows each line).
 */
export function planRegistration(picks: readonly PlacementPick[], facts: PlacementFacts): PlannedPlace[] {
  const sessions = new Map(facts.sessions.map(s => [s.sessionId, s]));
  const children = new Map(facts.children.map(c => [c.camperId, { dateOfBirth: c.dateOfBirth, busy: [...c.busy] }]));
  const seats = new Map<string, number>();
  for (const session of facts.sessions) {
    for (const c of session.classes) {
      seats.set(c.classId, c.seatsTaken);
    }
  }
  const ordered = [...picks].sort((a, b) => {
    const sa = sessions.get(a.sessionId);
    const sb = sessions.get(b.sessionId);
    const bySession = sa && sb ? bySessionOrder(sa, sb) : 0;

    return bySession || a.camperId.localeCompare(b.camperId) || a.sessionId.localeCompare(b.sessionId);
  });

  return ordered.map(pick => {
    const session = sessions.get(pick.sessionId);
    const child = children.get(pick.camperId);
    if (!session || !child) {
      return {
        camperId: pick.camperId,
        sessionId: pick.sessionId,
        outcome: { kind: 'refuse', reason: 'unknown_pick' },
      };
    }
    const outcome = placeChildInSession(child, session, id => seats.get(id) ?? 0);
    if (outcome.kind !== 'refuse') {
      const placed = session.classes.find(c => c.classId === outcome.classId);
      if (placed) {
        child.busy.push(...(placed.occurrences.length > 0 ? placed.occurrences : [placed]));
      }
      if (outcome.kind === 'enrol') {
        seats.set(outcome.classId, (seats.get(outcome.classId) ?? 0) + 1);
      }
    }

    return { camperId: pick.camperId, sessionId: pick.sessionId, outcome };
  });
}

/** The sentence a family or staff member sees for a refused placement. It names the child and the session. */
export function describePlacementRefusal(
  reason: PlacementRefusalReason,
  childName: string,
  sessionName: string,
): string {
  switch (reason) {
    case 'age_unknown':
      return `Add ${childName}'s date of birth in People before choosing ${sessionName}.`;
    case 'no_age_eligible_class':
      return `No class in ${sessionName} fits ${childName}'s age.`;
    case 'every_class_clashes':
      return `Every class in ${sessionName} that fits ${childName} clashes with a class ${childName} already has.`;
    case 'no_classes':
      return `${sessionName} has no classes yet.`;
    case 'dates_outside_session':
      return classDatesRefusal(true) ?? `Every class in ${sessionName} is outside its dates.`;
    case 'unknown_pick':
      return 'That choice is not recognised. Choose the children and sessions again.';
  }
}
