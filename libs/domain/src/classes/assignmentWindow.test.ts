import { describe, expect, it } from 'vitest';
import { isInWindow, isoWeekday } from './assignmentWindow';

// The doc's example (docs/ROLES.md): Art on Mondays from June 1 to June 30; Music on Wednesdays and Fridays from June 5 to June 25.
// 2027-06-07 is a Monday, 2027-06-09 a Wednesday, 2027-06-11 a Friday, 2027-06-14 a Monday.
const ART = { startsOn: '2027-06-01', endsOn: '2027-06-30' };
const MUSIC = { startsOn: '2027-06-05', endsOn: '2027-06-25' };
const MONDAY = [1];
const WED_FRI = [3, 5];

describe('isoWeekday', () => {
  it('numbers Monday as 1 and Sunday as 7', () => {
    expect(isoWeekday('2027-06-07')).toBe(1);
    expect(isoWeekday('2027-06-13')).toBe(7);
    expect(isoWeekday('1970-01-01')).toBe(4);
  });
});

describe('isInWindow', () => {
  it('is true inside the window on a class day', () => {
    expect(isInWindow('2027-06-07', ART, MONDAY)).toBe(true);
  });

  it('is true on the first and last day of the dates', () => {
    expect(isInWindow('2027-06-01', ART, [2])).toBe(true);
    expect(isInWindow('2027-06-30', ART, [3])).toBe(true);
  });

  it('is false before starts_on', () => {
    expect(isInWindow('2027-05-31', ART, [1])).toBe(false);
  });

  it('is false after ends_on', () => {
    expect(isInWindow('2027-07-05', ART, [1])).toBe(false);
  });

  it('is false on a day the class does not run', () => {
    expect(isInWindow('2027-06-08', ART, MONDAY)).toBe(false);
  });

  it('treats a null start as no limit before', () => {
    expect(isInWindow('2019-01-07', { startsOn: null, endsOn: '2027-06-30' }, MONDAY)).toBe(true);
  });

  it('treats a null end as no limit after', () => {
    expect(isInWindow('2030-03-04', { startsOn: '2027-06-01', endsOn: null }, MONDAY)).toBe(true);
  });

  it('treats two null dates as no limit at all, leaving only the working days', () => {
    const open = { startsOn: null, endsOn: null };
    expect(isInWindow('2030-03-04', open, [1])).toBe(true);
    expect(isInWindow('2030-03-05', open, [1])).toBe(false);
  });

  it('gives the doc example for Art: Monday in June, not the Monday after the 30th', () => {
    expect(isInWindow('2027-06-14', ART, MONDAY)).toBe(true);
    expect(isInWindow('2027-06-09', ART, MONDAY)).toBe(false);
    expect(isInWindow('2027-07-05', ART, MONDAY)).toBe(false);
  });

  it('gives the doc example for Music: Wednesday and Friday from June 5 to June 25', () => {
    expect(isInWindow('2027-06-09', MUSIC, WED_FRI)).toBe(true);
    expect(isInWindow('2027-06-11', MUSIC, WED_FRI)).toBe(true);
    expect(isInWindow('2027-06-07', MUSIC, WED_FRI)).toBe(false);
    expect(isInWindow('2027-06-02', MUSIC, WED_FRI)).toBe(false);
    expect(isInWindow('2027-06-30', MUSIC, WED_FRI)).toBe(false);
  });
});
