import { describe, expect, it } from 'vitest';
import {
  describePlacementRefusal,
  planRegistration,
  placeChildInSession,
  type PlacementClass,
  type PlacementSession,
} from './placement';

const DAY = '2026-07-06';
const ALL = { minAge: 0, maxAge: 120 };
const FIVE_TO_SEVEN = { minAge: 5, maxAge: 7 };
const EIGHT_TO_TEN = { minAge: 8, maxAge: 10 };

/** A class whose single day starts at `hour` (UTC) for one hour. */
function cls(id: string, hour: number, over: Partial<PlacementClass> = {}): PlacementClass {
  const startsAt = `2026-07-06T${String(hour).padStart(2, '0')}:00:00.000Z`;
  const endsAt = `2026-07-06T${String(hour + 1).padStart(2, '0')}:00:00.000Z`;

  return {
    classId: id,
    className: `Class ${id}`,
    startsAt,
    endsAt,
    occurrences: [{ startsAt, endsAt }],
    ageRange: ALL,
    capacity: 2,
    seatsTaken: 0,
    ...over,
  };
}

function session(classes: PlacementClass[], sessionId = 'S1'): PlacementSession {
  return { sessionId, sessionName: 'Winter Camp', sessionDay: DAY, classes };
}

const child = (
  camperId: string,
  dateOfBirth: string | null = '2019-01-01',
  busy: { startsAt: string; endsAt: string }[] = [],
) => ({
  camperId,
  dateOfBirth,
  busy,
});

describe('placeChildInSession (one child, one session)', () => {
  it('places the child in the first class with a free place, in start-time then id order', () => {
    const outcome = placeChildInSession(child('c1'), session([cls('b', 10), cls('a', 9)]), () => 0);

    expect(outcome).toEqual({ kind: 'enrol', classId: 'a', className: 'Class a' });
  });

  it('skips a full class and places the child in the next eligible one', () => {
    const classes = [cls('a', 9, { capacity: 2, seatsTaken: 2 }), cls('b', 10)];
    const outcome = placeChildInSession(child('c1'), session(classes), id => (id === 'a' ? 2 : 0));

    expect(outcome).toEqual({ kind: 'enrol', classId: 'b', className: 'Class b' });
  });

  it('skips a class whose age range does not fit the child', () => {
    const classes = [cls('young', 9, { ageRange: FIVE_TO_SEVEN }), cls('older', 10, { ageRange: EIGHT_TO_TEN })];
    // Born 2017-01-01: on 2026-07-06 the child is 9, so only the 8 to 10 class fits.
    const outcome = placeChildInSession(child('c1', '2017-01-01'), session(classes), () => 0);

    expect(outcome).toEqual({ kind: 'enrol', classId: 'older', className: 'Class older' });
  });

  it('skips a class that clashes with a day the child already holds', () => {
    const busy = [{ startsAt: '2026-07-06T09:30:00.000Z', endsAt: '2026-07-06T10:30:00.000Z' }];
    const outcome = placeChildInSession(child('c1', '2019-01-01', busy), session([cls('a', 9), cls('b', 11)]), () => 0);

    expect(outcome).toEqual({ kind: 'enrol', classId: 'b', className: 'Class b' });
  });

  it('places the child on the waitlist of the first age-eligible, non-clashing class when every class is full', () => {
    const classes = [cls('a', 9, { capacity: 1 }), cls('b', 10, { capacity: 1 })];
    const outcome = placeChildInSession(child('c1'), session(classes), () => 1);

    expect(outcome).toEqual({ kind: 'waitlist', classId: 'a', className: 'Class a' });
  });

  it('waitlists on the first class that does not clash when the first one does', () => {
    const busy = [{ startsAt: '2026-07-06T09:00:00.000Z', endsAt: '2026-07-06T10:00:00.000Z' }];
    const classes = [cls('a', 9, { capacity: 1 }), cls('b', 11, { capacity: 1 })];
    const outcome = placeChildInSession(child('c1', '2019-01-01', busy), session(classes), () => 1);

    expect(outcome).toEqual({ kind: 'waitlist', classId: 'b', className: 'Class b' });
  });

  it('refuses when no class is age-eligible, with a reason the message can name', () => {
    const outcome = placeChildInSession(child('c1'), session([cls('a', 9, { ageRange: EIGHT_TO_TEN })]), () => 0);

    expect(outcome).toEqual({ kind: 'refuse', reason: 'no_age_eligible_class' });
  });

  it('refuses when every age-eligible class clashes with the child', () => {
    const busy = [{ startsAt: '2026-07-06T09:00:00.000Z', endsAt: '2026-07-06T11:00:00.000Z' }];
    const outcome = placeChildInSession(child('c1', '2019-01-01', busy), session([cls('a', 9), cls('b', 10)]), () => 0);

    expect(outcome).toEqual({ kind: 'refuse', reason: 'every_class_clashes' });
  });

  it('refuses a child with no date of birth, and a session with no classes', () => {
    expect(placeChildInSession(child('c1', null), session([cls('a', 9)]), () => 0)).toEqual({
      kind: 'refuse',
      reason: 'age_unknown',
    });
    expect(placeChildInSession(child('c1'), session([]), () => 0)).toEqual({ kind: 'refuse', reason: 'no_classes' });
  });

  it('checks every day of a class for a clash, not only its first', () => {
    const later = { startsAt: '2026-07-13T09:00:00.000Z', endsAt: '2026-07-13T10:00:00.000Z' };
    const weekly = cls('a', 9, {
      occurrences: [
        { startsAt: '2026-07-06T09:00:00.000Z', endsAt: '2026-07-06T10:00:00.000Z' },
        { startsAt: '2026-07-13T09:00:00.000Z', endsAt: '2026-07-13T10:00:00.000Z' },
      ],
    });
    const outcome = placeChildInSession(child('c1', '2019-01-01', [later]), session([weekly, cls('b', 11)]), () => 0);

    expect(outcome).toEqual({ kind: 'enrol', classId: 'b', className: 'Class b' });
  });
});

describe('planRegistration (several children and sessions)', () => {
  it('gives each child their own place in the same class (siblings are not one seat)', () => {
    const facts = {
      sessions: [session([cls('a', 9, { capacity: 2 })])],
      children: [child('c1'), child('c2')],
    };
    const plan = planRegistration(
      [
        { camperId: 'c1', sessionId: 'S1' },
        { camperId: 'c2', sessionId: 'S1' },
      ],
      facts,
    );

    expect(plan.map(p => p.outcome)).toEqual([
      { kind: 'enrol', classId: 'a', className: 'Class a' },
      { kind: 'enrol', classId: 'a', className: 'Class a' },
    ]);
  });

  it('a seat one child takes is not given to the next child: the second child is placed or waitlisted', () => {
    const facts = {
      sessions: [session([cls('a', 9, { capacity: 1 }), cls('b', 10, { capacity: 1 })])],
      children: [child('c1'), child('c2')],
    };
    const plan = planRegistration(
      [
        { camperId: 'c1', sessionId: 'S1' },
        { camperId: 'c2', sessionId: 'S1' },
      ],
      facts,
    );

    expect(plan.map(p => p.outcome)).toEqual([
      { kind: 'enrol', classId: 'a', className: 'Class a' },
      { kind: 'enrol', classId: 'b', className: 'Class b' },
    ]);
  });

  it('orders the plan by session day and then id, whatever order the picks arrive in', () => {
    const second: PlacementSession = {
      sessionId: 'S2',
      sessionName: 'Later',
      sessionDay: '2026-08-01',
      classes: [cls('x', 9)],
    };
    const facts = { sessions: [second, session([cls('a', 9)])], children: [child('c1')] };
    const plan = planRegistration(
      [
        { camperId: 'c1', sessionId: 'S2' },
        { camperId: 'c1', sessionId: 'S1' },
      ],
      facts,
    );

    expect(plan.map(p => p.sessionId)).toEqual(['S1', 'S2']);
  });

  it('a class taken for one session blocks the same child from a clashing class of a later session', () => {
    const later: PlacementSession = {
      sessionId: 'S2',
      sessionName: 'Later',
      sessionDay: '2026-07-06',
      classes: [cls('x', 9)],
    };
    const facts = { sessions: [session([cls('a', 9)]), later], children: [child('c1')] };
    const plan = planRegistration(
      [
        { camperId: 'c1', sessionId: 'S1' },
        { camperId: 'c1', sessionId: 'S2' },
      ],
      facts,
    );

    expect(plan[0].outcome).toEqual({ kind: 'enrol', classId: 'a', className: 'Class a' });
    expect(plan[1].outcome).toEqual({ kind: 'refuse', reason: 'every_class_clashes' });
  });

  it('reports a pick whose session or child is not in the facts as unknown, without throwing', () => {
    const plan = planRegistration([{ camperId: 'nobody', sessionId: 'S1' }], {
      sessions: [session([cls('a', 9)])],
      children: [child('c1')],
    });

    expect(plan[0].outcome).toEqual({ kind: 'refuse', reason: 'unknown_pick' });
  });

  it('describes each refusal in words that name the child and the session', () => {
    expect(describePlacementRefusal('no_age_eligible_class', 'Ada', 'Winter Camp')).toBe(
      "No class in Winter Camp fits Ada's age.",
    );
    expect(describePlacementRefusal('age_unknown', 'Ada', 'Winter Camp')).toContain("Add Ada's date of birth");
  });
});
