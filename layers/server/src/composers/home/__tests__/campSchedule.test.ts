import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { campDayOf, classesOnCampDays, nextClassAfter } from '../campSchedule';

/** A camp in Los Angeles. A class at 09:00 on 4 Jan there is 17:00Z. */
const CAMP_TZ = 'America/Los_Angeles';
const klass = (id: string, startsAt: string) => ({ id, className: id, startsAt, location: 'Hall' });

describe('camp time on the home screens: the camp zone decides the day, not the browser or server zone', () => {
  const savedTz = process.env.TZ;

  // Run under zones far from the camp's, so any use of the server or browser zone would shift the day by hours.
  beforeEach(() => {
    process.env.TZ = 'Pacific/Kiritimati'; // UTC+14
  });
  afterEach(() => {
    if (savedTz === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = savedTz;
    }
  });

  it.each([
    ['09:00 camp time stays on the camp day', '2027-01-04T17:00:00.000Z', '2027-01-04'],
    ['23:30 the day before in UTC is still 4 Jan in the camp', '2027-01-05T07:30:00.000Z', '2027-01-04'],
    ['00:30 camp time on 5 Jan is 5 Jan (not 4 Jan)', '2027-01-05T08:30:00.000Z', '2027-01-05'],
  ])('%s', (_name, startsAt, day) => {
    expect(campDayOf(startsAt, CAMP_TZ)).toBe(day);
  });

  it('a parent schedule keeps the class on its camp day for a viewer in any browser zone', () => {
    const classes = [
      klass('mon-9am', '2027-01-04T17:00:00.000Z'), // Mon 4 Jan 09:00 camp time
      klass('tue-9am', '2027-01-05T17:00:00.000Z'), // Tue 5 Jan 09:00 camp time
      klass('next-mon', '2027-01-11T08:30:00.000Z'), // Mon 11 Jan 00:30 camp time: the day after the 7-day window from 4 Jan
    ];
    const week = classesOnCampDays(classes, '2027-01-04', 7, CAMP_TZ);
    expect(week.map(c => c.id)).toEqual(['mon-9am', 'tue-9am']);
    expect(classesOnCampDays(classes, '2027-01-04', 1, CAMP_TZ).map(c => c.id)).toEqual(['mon-9am']);
  });

  it('the next class is the first one after today in camp time', () => {
    const classes = [klass('today', '2027-01-04T17:00:00.000Z'), klass('later', '2027-01-06T17:00:00.000Z')];
    expect(nextClassAfter(classes, '2027-01-04', CAMP_TZ)?.id).toBe('later');
    expect(nextClassAfter([], '2027-01-04', CAMP_TZ)).toBeNull();
  });
});
