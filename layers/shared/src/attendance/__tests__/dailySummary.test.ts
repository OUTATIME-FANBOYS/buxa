import { describe, expect, it } from 'vitest';
import { campDays, dailySummary, hourIn, type SummaryPerson, type SummaryVisit } from '../dailySummary';

/*
 * Fixed fixtures in Asia/Kolkata (UTC+5:30). The camp days are 2027-07-01 and 2027-07-02.
 *   A  camper, in 08:30 on day 1, out 12:30 the same day (240 min), and back in 09:30 on day 2, still on site
 *   B  instructor (staff), in 09:30 on day 1, still on site at the end of day 2
 *   C  camper, in 18:30 on day 1, out 07:30 on day 2 (780 min): closes on day 2
 *   D  guardian (neither camper nor staff), in 09:00 on day 2, out 10:00 the same day (60 min)
 */
const people: SummaryPerson[] = [
  { id: 'a', roles: ['camper'] },
  { id: 'b', roles: ['instructor'] },
  { id: 'c', roles: ['camper'] },
  { id: 'd', roles: ['guardian'] },
];
const visits: SummaryVisit[] = [
  { personId: 'a', checkedInAt: '2027-07-01T03:00:00Z', checkedOutAt: '2027-07-01T07:00:00Z' },
  { personId: 'b', checkedInAt: '2027-07-01T04:00:00Z', checkedOutAt: null },
  { personId: 'c', checkedInAt: '2027-07-01T13:00:00Z', checkedOutAt: '2027-07-02T02:00:00Z' },
  { personId: 'd', checkedInAt: '2027-07-02T03:30:00Z', checkedOutAt: '2027-07-02T04:30:00Z' },
  { personId: 'a', checkedInAt: '2027-07-02T04:00:00Z', checkedOutAt: null },
];
const days = campDays('2027-07-01', '2027-07-02');

describe('campDays', () => {
  it('lists every day from the first to the last, inclusive, across a month end', () => {
    expect(campDays('2027-07-30', '2027-08-01')).toEqual(['2027-07-30', '2027-07-31', '2027-08-01']);
  });
});

describe('hourIn', () => {
  it('reads the hour in the camp zone, not in UTC', () => {
    // 03:00 UTC is 08:30 in Kolkata.
    expect(hourIn(new Date('2027-07-01T03:00:00Z'), 'Asia/Kolkata')).toBe(8);
  });
});

describe('dailySummary', () => {
  const summary = dailySummary(visits, people, days, 'Asia/Kolkata');

  it('counts the people on site at each day end, the campers and staff who checked in, and the visits that closed', () => {
    expect(summary.days).toEqual([
      {
        day: '2027-07-01',
        onSiteAtEnd: 2,
        campers: 2,
        staff: 1,
        arrivals: 3,
        closed: 1,
        averageMinutes: 240,
      },
      {
        day: '2027-07-02',
        onSiteAtEnd: 2,
        campers: 1,
        staff: 0,
        arrivals: 2,
        closed: 2,
        averageMinutes: 420,
      },
    ]);
  });

  it('counts a camper who checks in twice on one day once, and a guardian as neither camper nor staff', () => {
    const day2 = summary.days[1];
    expect(day2?.campers).toBe(1);
    expect(day2?.arrivals).toBe(2);
  });

  it('gives arrivals by hour in camp time, one count per day', () => {
    expect(summary.arrivalsByHour).toEqual([
      { hour: 8, counts: [1, 0] },
      { hour: 9, counts: [1, 2] },
      { hour: 18, counts: [1, 0] },
    ]);
  });

  it('leaves the average empty for a day when no visit closed on it', () => {
    const openOnly = dailySummary(visits.slice(1, 2), people, days, 'Asia/Kolkata');

    expect(openOnly.days.map(row => row.averageMinutes)).toEqual([null, null]);
    expect(openOnly.days[0]?.onSiteAtEnd).toBe(1);
    expect(openOnly.days[1]?.onSiteAtEnd).toBe(1);
  });

  it('a visit that closes after midnight in camp time counts as closed the next camp day, not the day it began', () => {
    const c = summary.days[1];
    expect(c?.closed).toBe(2);
    expect(summary.days[0]?.closed).toBe(1);
  });
});
