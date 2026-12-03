import { describe, expect, it } from 'vitest';
import { type AttendanceEntry } from '@buxa/contracts';
import { CAMP_TIME_ZONE_HEADER, attendanceFieldValue, csvFieldValue } from '../fields';
import { formatCampIsoWithOffset } from '../../time';

const display = { timeZone: 'America/Los_Angeles', clockFormat: '24h' } as const;
const entry: AttendanceEntry = {
  id: 'v1',
  personId: 'p1',
  personName: 'Mia Cole',
  // 18:30 UTC is 11:30 in Los Angeles (PDT, UTC-07:00) on 5 July 2027.
  checkedInAt: '2027-07-05T18:30:00.000Z',
  checkedInByName: 'Rosa',
  method: 'qr',
  checkedOutAt: '2027-07-05T22:05:00.000Z',
  checkedOutByName: 'Rosa',
  collectedByName: null,
  overrideReason: null,
  note: null,
  sessionName: 'Summer 1',
  className: 'Swim Juniors',
};

describe('the attendance CSV values', () => {
  it('writes the in and out times as ISO 8601 with the camp zone offset', () => {
    expect(csvFieldValue(entry, 'in', display)).toBe('2027-07-05T11:30:00-07:00');
    expect(csvFieldValue(entry, 'out', display)).toBe('2027-07-05T15:05:00-07:00');
  });

  it('writes "On site" in the out column for an open visit', () => {
    expect(csvFieldValue({ ...entry, checkedOutAt: null }, 'out', display)).toBe('On site');
  });

  it('keeps the table text for every other column', () => {
    for (const field of ['person', 'session', 'class', 'checkedInBy', 'method'] as const) {
      expect(csvFieldValue(entry, field, display)).toBe(attendanceFieldValue(entry, field, display));
    }
  });

  it('names the last column "Camp time zone"', () => {
    expect(CAMP_TIME_ZONE_HEADER).toBe('Camp time zone');
  });
});

describe('formatCampIsoWithOffset', () => {
  it('reads the zone offset at that instant, summer and winter', () => {
    expect(formatCampIsoWithOffset('2027-07-05T18:30:00Z', 'Europe/London')).toBe('2027-07-05T19:30:00+01:00');
    expect(formatCampIsoWithOffset('2027-01-05T18:30:00Z', 'Europe/London')).toBe('2027-01-05T18:30:00+00:00');
  });

  it('writes UTC with a zero offset', () => {
    expect(formatCampIsoWithOffset('2027-07-05T18:30:00Z', 'UTC')).toBe('2027-07-05T18:30:00+00:00');
  });

  it('moves the date when the camp zone is on the other side of midnight', () => {
    expect(formatCampIsoWithOffset('2027-07-05T02:00:00Z', 'America/Los_Angeles')).toBe('2027-07-04T19:00:00-07:00');
  });
});
