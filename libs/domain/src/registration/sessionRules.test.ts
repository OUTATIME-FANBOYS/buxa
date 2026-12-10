import { describe, expect, it } from 'vitest';
import {
  decideOneClassPerSession,
  decideSessionEligibility,
  decideSessionPurchase,
  placeInSession,
  type SessionClassSlot,
} from './sessionRules';

const RANGE = { minAge: 5, maxAge: 12 };
const SESSION_DAY = '2027-07-05';

describe('decideSessionEligibility (decision 2: the child fits the age range)', () => {
  it('allows a child inside the range on the day the session starts', () => {
    expect(decideSessionEligibility({ dateOfBirth: '2016-07-05', sessionDay: SESSION_DAY, ageRange: RANGE })).toEqual({
      kind: 'eligible',
      age: 11,
    });
  });

  it('includes both ends of the range', () => {
    expect(decideSessionEligibility({ dateOfBirth: '2022-07-05', sessionDay: SESSION_DAY, ageRange: RANGE }).kind).toBe(
      'eligible',
    );
    expect(decideSessionEligibility({ dateOfBirth: '2015-07-06', sessionDay: SESSION_DAY, ageRange: RANGE }).kind).toBe(
      'eligible',
    );
  });

  it('refuses a child who is too old, with their age and the range', () => {
    expect(decideSessionEligibility({ dateOfBirth: '2014-01-01', sessionDay: SESSION_DAY, ageRange: RANGE })).toEqual({
      kind: 'refuse',
      reason: 'age_out_of_range',
      age: 13,
      range: RANGE,
    });
  });

  it('refuses a child who turns the minimum age only after the session starts', () => {
    expect(decideSessionEligibility({ dateOfBirth: '2022-07-06', sessionDay: SESSION_DAY, ageRange: RANGE }).kind).toBe(
      'refuse',
    );
  });

  it('refuses when the date of birth is unknown and the session has a range', () => {
    expect(decideSessionEligibility({ dateOfBirth: null, sessionDay: SESSION_DAY, ageRange: RANGE })).toEqual({
      kind: 'refuse',
      reason: 'age_unknown',
    });
  });

  it('allows any child, even with no date of birth, when the session sets no range', () => {
    expect(decideSessionEligibility({ dateOfBirth: null, sessionDay: SESSION_DAY, ageRange: null })).toEqual({
      kind: 'eligible',
      age: null,
    });
  });
});

describe('decideSessionPurchase (decision 1: the price is paid once per child per session)', () => {
  it('allows the first purchase', () => {
    expect(decideSessionPurchase({ alreadyPurchased: false })).toEqual({ allow: true });
  });

  it('refuses a second purchase of the same session by the same child', () => {
    expect(decideSessionPurchase({ alreadyPurchased: true })).toEqual({ allow: false, reason: 'already_purchased' });
  });
});

const slot = (classId: string, startsAt: string, capacity: number, seatsTaken: number): SessionClassSlot => ({
  classId,
  startsAt,
  endsAt: startsAt.replace('T09', 'T10'),
  capacity,
  seatsTaken,
});

describe('placeInSession (decision 3: enrol when a seat is free, waitlist when full)', () => {
  const watercolor = slot('c-water', '2027-07-05T09:00:00Z', 2, 1);
  const acrylic = slot('c-acrylic', '2027-07-05T11:00:00Z', 2, 0);

  it('enrols the child in the first class with a free seat', () => {
    expect(placeInSession([acrylic, watercolor])).toEqual({ kind: 'enrol', classId: 'c-water' });
  });

  it('skips a full class and enrols in the next one with a seat', () => {
    const full = { ...watercolor, seatsTaken: 2 };
    expect(placeInSession([full, acrylic])).toEqual({ kind: 'enrol', classId: 'c-acrylic' });
  });

  it('waitlists the child on the first class when every class is full', () => {
    const fullWater = { ...watercolor, seatsTaken: 2 };
    const fullAcrylic = { ...acrylic, seatsTaken: 2 };
    expect(placeInSession([fullAcrylic, fullWater])).toEqual({ kind: 'waitlist', classId: 'c-water' });
  });

  it('breaks ties on the start time, then the class id, so the same answer is given every time', () => {
    const a = slot('b', '2027-07-05T09:00:00Z', 1, 0);
    const b = slot('a', '2027-07-05T09:00:00Z', 1, 0);
    expect(placeInSession([a, b])).toEqual({ kind: 'enrol', classId: 'a' });
  });

  it('skips a class that clashes with a time the child already holds', () => {
    const busy = [{ startsAt: '2027-07-05T09:30:00Z', endsAt: '2027-07-05T09:45:00Z' }];
    expect(placeInSession([watercolor, acrylic], busy)).toEqual({ kind: 'enrol', classId: 'c-acrylic' });
  });

  it('reports no placement when every class clashes with the child', () => {
    const busy = [{ startsAt: '2027-07-05T08:00:00Z', endsAt: '2027-07-05T12:00:00Z' }];
    expect(placeInSession([watercolor, acrylic], busy)).toEqual({ kind: 'none', reason: 'every_class_clashes' });
  });

  it('reports no placement when the session has no classes', () => {
    expect(placeInSession([])).toEqual({ kind: 'none', reason: 'no_classes' });
  });

  it('does not treat touching times as a clash (half-open spans)', () => {
    const busy = [{ startsAt: '2027-07-05T08:00:00Z', endsAt: '2027-07-05T09:00:00Z' }];
    expect(placeInSession([watercolor], busy)).toEqual({ kind: 'enrol', classId: 'c-water' });
  });
});

describe('decideOneClassPerSession (one enrolment per child per session)', () => {
  const choice = (camperId: string, sessionId: string, classId: string) => ({ camperId, sessionId, classId });

  it('allows one class per child in each session', () => {
    expect(decideOneClassPerSession([choice('kid-1', 'S1', 'watercolor'), choice('kid-1', 'S2', 'drama')])).toEqual({
      allow: true,
    });
  });

  it('allows two children to take different classes of the same session', () => {
    expect(decideOneClassPerSession([choice('kid-1', 'S1', 'watercolor'), choice('kid-2', 'S1', 'acrylic')])).toEqual({
      allow: true,
    });
  });

  it('refuses two classes of one session for one child', () => {
    expect(decideOneClassPerSession([choice('kid-1', 'S1', 'watercolor'), choice('kid-1', 'S1', 'acrylic')])).toEqual({
      allow: false,
      reason: 'one_class_per_session',
      camperId: 'kid-1',
      sessionId: 'S1',
      first: 'watercolor',
      second: 'acrylic',
    });
  });

  it('allows the same class named twice (that case is a duplicate selection, refused elsewhere)', () => {
    expect(
      decideOneClassPerSession([choice('kid-1', 'S1', 'watercolor'), choice('kid-1', 'S1', 'watercolor')]),
    ).toEqual({ allow: true });
  });
});
