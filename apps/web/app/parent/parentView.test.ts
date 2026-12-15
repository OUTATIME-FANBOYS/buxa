import { describe, expect, it } from 'vitest';
import type { ChildDetail, ChildMembership, ChildSession } from '@buxa/server/guardian/guardianPortal';
import {
  activeSeasonPass,
  ageOn,
  calendarDate,
  campDay,
  campToday,
  dayLabel,
  emergencyContactState,
  groupByWeek,
  initials,
  nextUp,
  scheduleCalendar,
  weekLabel,
  timeRange,
  weekStartOf,
} from './parentView';

const session = (startsAt: string, endsAt: string, className = 'Pottery'): ChildSession => ({
  sessionName: 'Summer 2027',
  className,
  location: 'Studio 2',
  startsAt,
  endsAt,
});

describe('ages and initials', () => {
  it('counts a birthday on the day itself', () => {
    expect(ageOn('2018-01-04', '2027-01-04')).toBe(9);
  });

  it('does not count a birthday the day before it falls', () => {
    expect(ageOn('2018-01-05', '2027-01-04')).toBe(8);
  });

  it('makes two capital letters from the first letter of each name', () => {
    expect(initials('cam', 'camper')).toBe('CC');
  });
});

describe('camp-local days', () => {
  it("uses the camp's day, not the viewer's or UTC's", () => {
    // 06:00 UTC on 5 Jan is 22:00 on 4 Jan in Los Angeles: the camp's today is still the 4th.
    const now = new Date('2027-01-05T06:00:00Z');

    expect(campToday('America/Los_Angeles', now)).toBe('2027-01-04');
    expect(campDay('2027-01-05T06:00:00Z', 'UTC')).toBe('2027-01-05');
  });
});

describe('weeks', () => {
  it('starts the week on the Monday, for a Wednesday and for a Sunday', () => {
    expect(weekStartOf('2027-01-06')).toBe('2027-01-04');
    expect(weekStartOf('2027-01-10')).toBe('2027-01-04');
  });

  it('keeps a Monday as the start of its own week', () => {
    expect(weekStartOf('2027-01-04')).toBe('2027-01-04');
  });

  it('labels a week with its Monday', () => {
    expect(weekLabel('2027-01-04')).toBe('Week of 4 Jan');
  });

  it('groups sessions by the camp-local week, so a late Sunday stays in its week', () => {
    // 23:30 on Sunday 10 Jan in Los Angeles is 07:30 UTC on Monday 11 Jan. The camp's week is still the one starting 4 Jan.
    const sessions = [
      session('2027-01-05T17:00:00Z', '2027-01-05T19:00:00Z'),
      session('2027-01-11T07:30:00Z', '2027-01-11T08:30:00Z', 'Painting'),
      session('2027-01-12T17:00:00Z', '2027-01-12T19:00:00Z'),
    ];

    const groups = groupByWeek(sessions, 'America/Los_Angeles', s => s.startsAt);

    // The Sunday-night session stays with the week of 4 Jan; the Tuesday session (12 Jan) starts the next camp week.
    expect(groups.map(g => g.weekStart)).toEqual(['2027-01-04', '2027-01-11']);
    expect(groups[0].items.map(s => s.className)).toEqual(['Pottery', 'Painting']);
    expect(groups[1].items).toHaveLength(1);
  });

  it('starts a new group when the camp-local week changes', () => {
    const groups = groupByWeek(
      [
        session('2027-01-05T17:00:00Z', '2027-01-05T19:00:00Z'),
        session('2027-01-12T17:00:00Z', '2027-01-12T19:00:00Z'),
      ],
      'UTC',
      s => s.startsAt,
    );

    expect(groups.map(g => g.weekStart)).toEqual(['2027-01-04', '2027-01-11']);
  });
});

describe('calendar dates', () => {
  it('writes a date with no time in full, as "15 Jun 2013"', () => {
    expect(calendarDate('2013-06-15')).toBe('15 Jun 2013');
  });
});

describe('days in the camp zone', () => {
  it('shows a 13:00 Sydney session on its own Monday', () => {
    // 13:00 in Sydney on Monday 4 Jan 2027 is 02:00 UTC on the same day.
    expect(dayLabel('2027-01-04T02:00:00Z', 'Australia/Sydney')).toBe('Mon 4 Jan');
  });
});

describe('time ranges', () => {
  it('reads 13:00 to 15:00 in the camp zone, with an en dash between', () => {
    // 13:00 to 15:00 in Sydney on 4 Jan 2027 is 02:00 to 04:00 UTC.
    expect(timeRange('2027-01-04T02:00:00Z', '2027-01-04T04:00:00Z', 'Australia/Sydney', '24h')).toBe('13:00–15:00');
  });
});

describe('the next class', () => {
  const sessions = [
    session('2027-01-04T17:00:00Z', '2027-01-04T19:00:00Z', 'Pottery'),
    session('2027-01-06T17:00:00Z', '2027-01-06T19:00:00Z', 'Painting'),
  ];

  it('is the first session that has not started', () => {
    const now = Date.parse('2027-01-04T18:00:00Z');

    expect(nextUp(sessions, now)?.className).toBe('Painting');
  });

  it('is nothing when every session has started', () => {
    expect(nextUp(sessions, Date.parse('2027-02-01T00:00:00Z'))).toBeNull();
  });
});

describe('emergency contact', () => {
  const child = (overrides: Partial<ChildDetail>): ChildDetail => ({
    id: 'c1',
    givenName: 'Cam',
    familyName: 'Camper',
    dateOfBirth: '2018-01-04',
    emergencyContactName: null,
    emergencyContactPhone: null,
    emergencyContactRelationship: null,
    classes: [],
    ...overrides,
  });

  it('is missing when there is no name', () => {
    expect(emergencyContactState(child({})).kind).toBe('missing');
  });

  it('is missing when the name is only spaces', () => {
    expect(emergencyContactState(child({ emergencyContactName: '   ' })).kind).toBe('missing');
  });

  it('is on file, with the relationship and phone, when there is a name', () => {
    expect(
      emergencyContactState(
        child({
          emergencyContactName: 'Gina',
          emergencyContactRelationship: 'Mother',
          emergencyContactPhone: '555 0100',
        }),
      ),
    ).toEqual({ kind: 'on-file', name: 'Gina', detail: 'Mother · 555 0100' });
  });
});

describe('season pass', () => {
  const pass = (overrides: Partial<ChildMembership>): ChildMembership => ({
    plan: 'Season pass',
    startsOn: '2027-01-01',
    endsOn: '2027-03-31',
    revokedAt: null,
    ...overrides,
  });

  it('is the membership that runs on the day', () => {
    expect(activeSeasonPass([pass({})], '2027-01-04')?.plan).toBe('Season pass');
  });

  it('never counts a revoked membership', () => {
    expect(activeSeasonPass([pass({ revokedAt: '2027-01-02T00:00:00Z' })], '2027-01-04')).toBeNull();
  });

  it('is nothing when the day is outside the dates', () => {
    expect(activeSeasonPass([pass({})], '2027-04-01')).toBeNull();
  });
});

describe('calendar file', () => {
  const child = { id: 'c1', givenName: 'Cam', familyName: 'Camper', dateOfBirth: '2018-01-04' };

  it('writes each session at its exact UTC instant', () => {
    // 13:00 in Sydney on Monday 4 Jan 2027 is 02:00 UTC.
    const ics = scheduleCalendar(
      [{ child, session: session('2027-01-04T02:00:00Z', '2027-01-04T04:00:00Z') }],
      'Summer Camp',
      new Date('2027-01-01T00:00:00Z'),
    );

    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART:20270104T020000Z');
    expect(ics).toContain('DTEND:20270104T040000Z');
    expect(ics).toContain('SUMMARY:Pottery (Cam)');
  });

  it('has one event for each session', () => {
    const ics = scheduleCalendar(
      [
        { child, session: session('2027-01-04T02:00:00Z', '2027-01-04T04:00:00Z') },
        { child, session: session('2027-01-05T02:00:00Z', '2027-01-05T04:00:00Z', 'Painting') },
      ],
      'Summer Camp',
      new Date('2027-01-01T00:00:00Z'),
    );

    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  });
});
