import { describe, expect, it } from 'vitest';
import { type Interval, MS_PER_MINUTE } from './interval';
import { checkRules, type RuleContext, type SchedulingBooking, type SchedulingRule } from './rules';

const DAY_MINUTES = 24 * 60;
const DAY = Date.UTC(2027, 4, 10);

/** A clock time on camp day `day` (0 is the first day), in minutes past midnight of that day. */
const clock = (hour: number, minute = 0, day = 0): number =>
  DAY + (day * DAY_MINUTES + hour * 60 + minute) * MS_PER_MINUTE;

const book = (id: string, subjectId: string, from: number, to: number): SchedulingBooking => ({
  id,
  subjectId,
  interval: { start: from, end: to },
});

const days: Interval[] = [
  { start: clock(0, 0, 0), end: clock(0, 0, 1) },
  { start: clock(0, 0, 1), end: clock(0, 0, 2) },
];
const context: RuleContext = { days };

/** The booking ids of each violation, in report order. */
const idsOf = (rules: SchedulingRule[], bookings: SchedulingBooking[]): string[][] =>
  checkRules(rules, bookings, context).map(v => v.bookingIds);

describe('working hours: at most N hours per staff member per camp day', () => {
  const maxTen: SchedulingRule[] = [{ kind: 'working-hours', maxHours: 10 }];

  it.each([
    ['exactly the limit is allowed', [book('a', 's1', clock(8), clock(18))], []],
    ['one minute over the limit is reported with the booking', [book('a', 's1', clock(8), clock(18, 1))], [['a']]],
    [
      'two bookings that add up to exactly the limit are allowed',
      [book('a', 's1', clock(8), clock(13)), book('b', 's1', clock(14), clock(19))],
      [],
    ],
    [
      'two bookings one minute over the limit are both named',
      [book('a', 's1', clock(8), clock(13)), book('b', 's1', clock(14), clock(19, 1))],
      [['a', 'b']],
    ],
    [
      'another staff member has their own limit',
      [book('a', 's1', clock(8), clock(18)), book('b', 's2', clock(8), clock(18))],
      [],
    ],
  ])('%s', (_name, bookings, expected) => {
    expect(idsOf(maxTen, bookings)).toEqual(expected);
  });

  it('counts only the part of a booking that falls on each day when it crosses midnight', () => {
    const overnight = [book('night', 's1', clock(14), clock(6, 0, 1))];

    expect(idsOf([{ kind: 'working-hours', maxHours: 10 }], overnight)).toEqual([]);
    expect(idsOf([{ kind: 'working-hours', maxHours: 9 }], overnight)).toEqual([['night']]);
  });

  it('reports the day that is over, with that day as the interval', () => {
    const violations = checkRules(
      [{ kind: 'working-hours', maxHours: 9 }],
      [book('night', 's1', clock(14), clock(6, 0, 1))],
      context,
    );

    expect(violations).toEqual([{ kind: 'working-hours', subjectId: 's1', bookingIds: ['night'], interval: days[0] }]);
  });
});

describe('rest period: at least R hours between one booking and the next', () => {
  const tenHours: SchedulingRule[] = [{ kind: 'rest-period', minHours: 10 }];

  it.each([
    [
      'exactly the minimum is allowed',
      [book('a', 's1', clock(8), clock(12)), book('b', 's1', clock(22), clock(23))],
      [],
    ],
    [
      'one minute short is reported with both bookings',
      [book('a', 's1', clock(8), clock(12)), book('b', 's1', clock(21, 59), clock(23))],
      [['a', 'b']],
    ],
    [
      "a short booking inside a long one does not hide the long booking's rest gap to the next",
      [
        book('a', 's1', clock(8), clock(20)),
        book('c', 's1', clock(9), clock(9, 30)),
        book('b', 's1', clock(21), clock(22)),
      ],
      [
        ['a', 'c'],
        ['a', 'b'],
      ],
    ],
    [
      'overlapping bookings leave no rest and are reported',
      [book('a', 's1', clock(8), clock(12)), book('b', 's1', clock(11), clock(13))],
      [['a', 'b']],
    ],
    [
      'another staff member is not affected',
      [book('a', 's1', clock(8), clock(12)), book('b', 's2', clock(13), clock(14))],
      [],
    ],
  ])('%s', (_name, bookings, expected) => {
    expect(idsOf(tenHours, bookings)).toEqual(expected);
  });

  it('gives the gap as the interval, from the end of one booking to the start of the next', () => {
    const violations = checkRules(
      tenHours,
      [book('a', 's1', clock(8), clock(12)), book('b', 's1', clock(21), clock(22))],
      context,
    );

    expect(violations).toEqual([
      { kind: 'rest-period', subjectId: 's1', bookingIds: ['a', 'b'], interval: { start: clock(12), end: clock(21) } },
    ]);
  });
});

describe('opening hours: a booking lies inside the resource window for its day', () => {
  const window = { start: clock(9), end: clock(17) };
  const rule: SchedulingRule[] = [{ kind: 'opening-hours', subjectId: 'room-1', windows: [window] }];

  it.each([
    ['exactly the opening and closing instants is allowed', [book('a', 'room-1', clock(9), clock(17))], []],
    ['one minute before opening is reported', [book('a', 'room-1', clock(8, 59), clock(12))], [['a']]],
    ['one minute after closing is reported', [book('a', 'room-1', clock(12), clock(17, 1))], [['a']]],
    [
      'a booking that starts inside and runs past closing is reported',
      [book('a', 'room-1', clock(16), clock(18))],
      [['a']],
    ],
    [
      'a booking for another resource is not checked against this room',
      [book('a', 'canoe-2', clock(6), clock(23))],
      [],
    ],
  ])('%s', (_name, bookings, expected) => {
    expect(idsOf(rule, bookings)).toEqual(expected);
  });

  it('checks a booking against the window of its own day', () => {
    const twoDays: SchedulingRule[] = [
      {
        kind: 'opening-hours',
        subjectId: 'room-1',
        windows: [window, { start: clock(9, 0, 1), end: clock(12, 0, 1) }],
      },
    ];

    expect(idsOf(twoDays, [book('a', 'room-1', clock(10, 0, 1), clock(12, 0, 1))])).toEqual([]);
    expect(idsOf(twoDays, [book('b', 'room-1', clock(12, 0, 1), clock(13, 0, 1))])).toEqual([['b']]);
  });
});

describe('checkRules', () => {
  it('returns nothing when there are no rules or no bookings', () => {
    expect(checkRules([], [book('a', 's1', clock(8), clock(18))], context)).toEqual([]);
    expect(checkRules([{ kind: 'working-hours', maxHours: 1 }], [], context)).toEqual([]);
  });

  it('reports the breaches of every rule together, in rule order', () => {
    const rules: SchedulingRule[] = [
      { kind: 'working-hours', maxHours: 4 },
      { kind: 'rest-period', minHours: 10 },
    ];
    const bookings = [book('a', 's1', clock(8), clock(12)), book('b', 's1', clock(13), clock(14))];

    expect(checkRules(rules, bookings, context).map(v => v.kind)).toEqual(['working-hours', 'rest-period']);
  });
});
