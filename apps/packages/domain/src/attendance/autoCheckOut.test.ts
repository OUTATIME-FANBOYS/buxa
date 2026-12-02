import { describe, expect, it } from 'vitest';
import { autoCheckOutAt, autoCheckOutBoundary } from './autoCheckOut';

const iso = (value: string): Date => new Date(value);

describe('autoCheckOutAt (camp-local 23:00)', () => {
  it('leaves a visit open at 22:59 camp time', () => {
    // London in summer is UTC+1: 09:00 BST check-in; 22:59 BST is 21:59 UTC.
    expect(autoCheckOutAt(iso('2027-07-10T08:00:00Z'), iso('2027-07-10T21:59:00Z'), 'Europe/London')).toBeNull();
  });

  it('closes at 23:00 of the day the visit started, at that exact instant', () => {
    const result = autoCheckOutAt(iso('2027-07-10T08:00:00Z'), iso('2027-07-10T22:00:00Z'), 'Europe/London');
    expect(result?.toISOString()).toBe('2027-07-10T22:00:00.000Z');
  });

  it('uses the same 23:00 when the run happens later than 23:00', () => {
    const result = autoCheckOutAt(iso('2027-07-10T08:00:00Z'), iso('2027-07-10T22:25:00Z'), 'Europe/London');
    expect(result?.toISOString()).toBe('2027-07-10T22:00:00.000Z');
  });

  it('closes a visit left open from an earlier day at that earlier 23:00', () => {
    // Started at 10:00 London time on 9 July, still open at 00:05 on 11 July.
    const result = autoCheckOutAt(iso('2027-07-09T09:00:00Z'), iso('2027-07-10T23:05:00Z'), 'Europe/London');
    expect(result?.toISOString()).toBe('2027-07-09T22:00:00.000Z');
  });

  it('never closes a visit before its check-in', () => {
    // Checked in at 23:30 London time: the boundary has passed, so the check-out is the check-in itself.
    const checkedIn = iso('2027-07-10T22:30:00Z');
    const result = autoCheckOutAt(checkedIn, iso('2027-07-10T22:40:00Z'), 'Europe/London');
    expect(result?.toISOString()).toBe(checkedIn.toISOString());
  });

  it('uses the camp zone, not UTC: a New York camp closes at 23:00 EDT', () => {
    const checkedIn = iso('2027-07-10T13:00:00Z');
    expect(autoCheckOutAt(checkedIn, iso('2027-07-11T02:59:00Z'), 'America/New_York')).toBeNull();
    expect(autoCheckOutAt(checkedIn, iso('2027-07-11T03:00:00Z'), 'America/New_York')?.toISOString()).toBe(
      '2027-07-11T03:00:00.000Z',
    );
  });

  it('follows winter time in London (23:00 GMT is 23:00 UTC)', () => {
    expect(autoCheckOutBoundary(iso('2027-01-10T10:00:00Z'), 'Europe/London').toISOString()).toBe(
      '2027-01-10T23:00:00.000Z',
    );
  });
});
