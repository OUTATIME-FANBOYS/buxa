import { describe, expect, it } from 'vitest';
import {
  CLASS_PLAN,
  SESSION_PLAN,
  TEACHER_PLAN,
  isFictionalEmail,
  pickDeveloperOwner,
  plannedCampersAreInRoster,
  resolveClassPlan,
  resolveSessionPlan,
} from './classes';

const RUN_DAY = new Date('2026-12-04T12:00:00Z');

describe('the class plan', () => {
  it('has two sessions, one public, and three classes across them', () => {
    expect(SESSION_PLAN.map(s => s.name)).toEqual(['Summer Session', 'Art Session']);
    expect(SESSION_PLAN.filter(s => s.isPublic)).toHaveLength(1);
    expect(CLASS_PLAN).toHaveLength(3);
  });

  it('counts the session dates from the day the seed runs', () => {
    expect(resolveSessionPlan(RUN_DAY).map(s => [s.name, s.startsOn, s.endsOn])).toEqual([
      ['Summer Session', '2027-01-03', '2027-02-13'],
      ['Art Session', '2026-12-11', '2026-12-18'],
    ]);
  });

  it('puts each class on its session day, at its UTC times', () => {
    expect(resolveClassPlan(RUN_DAY).map(c => [c.name, c.startsAt, c.endsAt])).toEqual([
      ['Swim Stars', '2027-01-03T09:00:00Z', '2027-01-03T10:30:00Z'],
      ['Trail Explorers', '2027-01-04T13:00:00Z', '2027-01-04T15:00:00Z'],
      ['Watercolour Basics', '2026-12-13T10:00:00Z', '2026-12-13T12:00:00Z'],
    ]);
  });

  it('moves every date with the run day, so the sample stays current', () => {
    const later = resolveClassPlan(new Date('2030-03-01T00:00:00Z'));
    expect(later.find(c => c.name === 'Watercolour Basics')?.startsAt).toBe('2030-03-10T10:00:00Z');
  });

  it('keeps every class inside its session dates (UTC is the camp timezone)', () => {
    const sessions = resolveSessionPlan(RUN_DAY);
    for (const cls of resolveClassPlan(RUN_DAY)) {
      const session = sessions.find(s => s.name === cls.session);
      const day = cls.startsAt.slice(0, 10);
      expect(session !== undefined && day >= session.startsOn && day <= session.endsOn).toBe(true);
      expect(cls.endsAt > cls.startsAt).toBe(true);
    }
  });

  it('gives every name a unique key, so a second run finds the same rows', () => {
    const sessionNames = SESSION_PLAN.map(s => s.name);
    const classNames = CLASS_PLAN.map(c => c.name);
    expect(new Set(sessionNames).size).toBe(sessionNames.length);
    expect(new Set(classNames).size).toBe(classNames.length);
  });

  it('enrols campers that exist in the roster, and has one class past its capacity for a waitlist', () => {
    expect(plannedCampersAreInRoster()).toBe(true);
    const small = CLASS_PLAN.find(c => c.name === 'Swim Stars');
    expect(small !== undefined && small.campers.length > small.capacity).toBe(true);
    for (const cls of CLASS_PLAN.filter(c => c !== small)) {
      expect(cls.campers.length).toBeLessThanOrEqual(cls.capacity);
    }
  });

  it('assigns the teacher to exactly one class, with the reserved fictional email', () => {
    expect(CLASS_PLAN.filter(c => c.hasTeacher).map(c => c.name)).toEqual(['Watercolour Basics']);
    expect(TEACHER_PLAN.email).toBe('teacher.demo@example.test');
    expect(isFictionalEmail(TEACHER_PLAN.email)).toBe(true);
  });
});

describe('pickDeveloperOwner', () => {
  it('picks the one real account, ignoring the fictional staff', () => {
    expect(pickDeveloperOwner(['adam.admin@example.com', 'teacher.demo@example.test', 'me@studio.dev'])).toEqual({
      kind: 'one',
      email: 'me@studio.dev',
    });
  });

  it('picks nobody when only fictional accounts exist', () => {
    expect(pickDeveloperOwner(['olive.owner@example.com'])).toEqual({ kind: 'none' });
  });

  it('does not guess between several real accounts', () => {
    expect(pickDeveloperOwner(['a@studio.dev', 'b@studio.dev'])).toEqual({ kind: 'many', count: 2 });
  });
});
