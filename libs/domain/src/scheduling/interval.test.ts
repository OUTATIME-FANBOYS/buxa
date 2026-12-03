import { describe, expect, it } from 'vitest';
import { intersectInterval, intervalsOverlap, isValidInterval, type Interval, MS_PER_MINUTE } from './interval';

const at = (iso: string): number => Date.parse(iso);

/** A span from a clock time to a clock time on the same day (UTC), in whole minutes from midnight. */
const minutes = (from: number, to: number): Interval => ({
  start: Date.UTC(2027, 4, 10) + from * MS_PER_MINUTE,
  end: Date.UTC(2027, 4, 10) + to * MS_PER_MINUTE,
});

describe('intervalsOverlap', () => {
  it.each([
    ['touching: one ends where the next starts', minutes(540, 720), minutes(720, 780), false],
    ['touching in reverse order', minutes(720, 780), minutes(540, 720), false],
    ['disjoint', minutes(540, 600), minutes(660, 720), false],
    ['nested: one inside the other', minutes(540, 780), minutes(600, 660), true],
    ['nested, sharing the start', minutes(540, 780), minutes(540, 600), true],
    ['crossing: starts inside the other', minutes(540, 660), minutes(600, 720), true],
    ['identical', minutes(540, 660), minutes(540, 660), true],
    ['one minute of shared time at the edge', minutes(540, 661), minutes(660, 720), true],
    [
      'crossing midnight, overlapping the next morning',
      { start: at('2027-05-10T23:00:00Z'), end: at('2027-05-11T01:00:00Z') },
      { start: at('2027-05-11T00:30:00Z'), end: at('2027-05-11T02:00:00Z') },
      true,
    ],
    [
      'crossing midnight, touching the next morning at midnight',
      { start: at('2027-05-10T23:00:00Z'), end: at('2027-05-11T00:00:00Z') },
      { start: at('2027-05-11T00:00:00Z'), end: at('2027-05-11T02:00:00Z') },
      false,
    ],
    [
      'New York spring forward (2027-03-14): 01:30 EST to 03:30 EDT is one real hour, overlapping 03:00 EDT onward',
      { start: at('2027-03-14T01:30:00-05:00'), end: at('2027-03-14T03:30:00-04:00') },
      { start: at('2027-03-14T03:00:00-04:00'), end: at('2027-03-14T04:00:00-04:00') },
      true,
    ],
    [
      'New York spring forward: a booking that ends at 03:00 EDT touches one that starts then',
      { start: at('2027-03-14T01:30:00-05:00'), end: at('2027-03-14T03:00:00-04:00') },
      { start: at('2027-03-14T03:00:00-04:00'), end: at('2027-03-14T04:00:00-04:00') },
      false,
    ],
    [
      'New York fall back (2027-11-07): 01:00 EDT to 01:00 EST spans 2 real hours, so the repeated 01:30 EDT overlaps it',
      { start: at('2027-11-07T01:00:00-04:00'), end: at('2027-11-07T01:00:00-05:00') },
      { start: at('2027-11-07T01:30:00-04:00'), end: at('2027-11-07T01:45:00-04:00') },
      true,
    ],
    [
      'New York fall back: the 01:30 EST that comes after the repeated hour does not overlap the span that ends at 01:00 EST',
      { start: at('2027-11-07T01:00:00-04:00'), end: at('2027-11-07T01:00:00-05:00') },
      { start: at('2027-11-07T01:30:00-05:00'), end: at('2027-11-07T02:00:00-05:00') },
      false,
    ],
    [
      'London fall back (2027-10-31): 01:30 BST and 01:30 GMT are one hour apart in instants',
      { start: at('2027-10-31T01:30:00+01:00'), end: at('2027-10-31T02:00:00+01:00') },
      { start: at('2027-10-31T01:30:00+00:00'), end: at('2027-10-31T02:00:00+00:00') },
      false,
    ],
  ])('%s', (_name, a, b, expected) => {
    expect(intervalsOverlap(a, b)).toBe(expected);
    expect(intervalsOverlap(b, a)).toBe(expected);
  });
});

describe('the DST fixtures straddle real offset changes', () => {
  const offsetAt = (instant: number, timeZone: string): string =>
    new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
      .formatToParts(new Date(instant))
      .find(part => part.type === 'timeZoneName')?.value ?? '';

  it.each([
    ['America/New_York', at('2027-03-14T01:59:00-05:00'), at('2027-03-14T03:01:00-04:00')],
    ['America/New_York', at('2027-11-07T01:59:00-04:00'), at('2027-11-07T01:01:00-05:00')],
    ['Europe/London', at('2027-10-31T01:59:00+01:00'), at('2027-10-31T01:01:00+00:00')],
  ])('%s has different offsets before and after the change', (zone, before, after) => {
    expect(offsetAt(before, zone)).not.toBe(offsetAt(after, zone));
  });
});

describe('isValidInterval', () => {
  it.each([
    ['a span with an end after its start', { start: 1, end: 2 }, true],
    ['an empty span', { start: 1, end: 1 }, false],
    ['an inverted span', { start: 2, end: 1 }, false],
    ['a non-finite start', { start: Number.NaN, end: 1 }, false],
    ['an infinite end', { start: 1, end: Number.POSITIVE_INFINITY }, false],
  ])('%s', (_name, interval, expected) => {
    expect(isValidInterval(interval)).toBe(expected);
  });
});

describe('intersectInterval', () => {
  it.each([
    ['nested keeps the inner span', minutes(540, 780), minutes(600, 660), minutes(600, 660)],
    ['crossing keeps the shared part', minutes(540, 660), minutes(600, 720), minutes(600, 660)],
    ['touching shares no time', minutes(540, 720), minutes(720, 780), null],
    ['disjoint shares no time', minutes(540, 600), minutes(660, 720), null],
  ])('%s', (_name, a, b, expected) => {
    expect(intersectInterval(a, b)).toEqual(expected);
  });
});
