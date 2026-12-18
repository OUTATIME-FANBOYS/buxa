import { describe, expect, it } from 'vitest';
import type { AttendanceFilter } from '@buxa/contracts';
import type { Actor } from '@buxa/domain';
import { createClassService, type ClassService } from '../../classes/ClassService';
import type { InMemoryClassRepository } from '../../classes/InMemoryClassRepository';
import { JULY_SESSION, painting, robotics, enrolAsMember } from '../../classes/__tests__/fixtures';
import { createCamp, thrown, type Camp } from '../../shared/__tests__/support';
import { createStaffReports, type StaffReports } from '../StaffReports';

/*
 * A seeded camp for the reports, in UTC. A July session (live) has two class days: Robotics, capacity 2, with two enrolled and one
 * waitlisted (`Robotics, "Pro"`, so the CSV escaping is exercised), and Painting, capacity 10, with one enrolled. A Winter session
 * (draft) has one Art class with nobody in it. Visits: Kim (10 July, checked out), Mo (10 July, still on site), Ben (11 July,
 * checked out).
 */

const FILTER: AttendanceFilter = { from: '2027-07-01', to: '2027-07-31' };
const ROBOTICS_TIMES = { startsAt: '2027-07-10T09:00:00Z', endsAt: '2027-07-10T12:00:00Z' };
const PAINTING_TIMES = { startsAt: '2027-07-10T13:00:00Z', endsAt: '2027-07-10T15:00:00Z' };
const ART_TIMES = { startsAt: '2027-12-02T09:00:00Z', endsAt: '2027-12-02T12:00:00Z' };

async function build(): Promise<{
  camp: Camp;
  reports: StaffReports;
  classes: ClassService;
  admin: Actor;
}> {
  const camp = await createCamp('UTC', '2027-07-10T16:00:00Z');
  const admin = camp.actor('admin');
  const store = camp.repos.classes as InMemoryClassRepository;
  const classes = createClassService({ repo: camp.repos.classes, timezoneOf: () => Promise.resolve('UTC') });
  const unwrap = <T>(outcome: { ok: true; value: T } | { ok: false; failure: { message: string } }): T => {
    if (!outcome.ok) {
      throw new Error(outcome.failure.message);
    }

    return outcome.value;
  };

  const july = unwrap(await classes.createSession(admin, JULY_SESSION));
  unwrap(await classes.publishSession(admin, july.id));
  const winter = unwrap(
    await classes.createSession(admin, {
      ...JULY_SESSION,
      name: 'Winter camp',
      startsOn: '2027-12-01',
      endsOn: '2027-12-14',
    }),
  );
  const roboticsId = unwrap(
    await classes.addClass(admin, july.id, {
      ...robotics,
      name: 'Robotics, "Pro"',
      ...ROBOTICS_TIMES,
      instructorIds: [],
    }),
  ).id;
  const paintingId = unwrap(
    await classes.addClass(admin, july.id, { ...painting, ...PAINTING_TIMES, instructorIds: [] }),
  ).id;
  unwrap(await classes.addClass(admin, winter.id, { ...painting, name: 'Art', ...ART_TIMES, instructorIds: [] }));

  const camper = async (givenName: string) => {
    const person = await camp.people.create(admin, {
      dateOfBirth: '1985-06-15',
      phone: '+1 555 0100',
      givenName,
      familyName: 'Camp',
      roles: ['participant'],
    });
    store.seedCamper(camp.orgId, person.id, givenName, '2016-03-01'); // 11 in July 2027

    return person.id;
  };
  const kim = await camper('Kim');
  const mo = await camper('Mo');
  const ben = await camper('Ben');
  const cy = await camper('Cy');
  unwrap(await enrolAsMember(store, classes, admin, { classId: roboticsId, camperId: kim, waitlistIfFull: false }));
  unwrap(await enrolAsMember(store, classes, admin, { classId: roboticsId, camperId: ben, waitlistIfFull: false }));
  unwrap(await enrolAsMember(store, classes, admin, { classId: roboticsId, camperId: cy, waitlistIfFull: true }));
  unwrap(await enrolAsMember(store, classes, admin, { classId: paintingId, camperId: mo, waitlistIfFull: false }));

  const visit = {
    method: 'manual' as const,
    overrideReason: null,
    note: null,
    sessionId: null,
    sessionUnassigned: false,
  };
  await camp.repos.attendance.checkIn(admin, { ...visit, personId: kim, at: '2027-07-10T09:00:00Z' });
  await camp.repos.attendance.checkOut(admin, {
    personId: kim,
    at: '2027-07-10T15:00:00Z',
    collectedByPersonId: null,
    overrideReason: null,
    note: null,
  });
  await camp.repos.attendance.checkIn(admin, { ...visit, personId: mo, at: '2027-07-10T09:30:00Z' });
  await camp.repos.attendance.checkIn(admin, { ...visit, personId: ben, at: '2027-07-11T09:00:00Z' });
  await camp.repos.attendance.checkOut(admin, {
    personId: ben,
    at: '2027-07-11T15:00:00Z',
    collectedByPersonId: null,
    overrideReason: null,
    note: null,
  });

  const reports = createStaffReports({
    classes,
    attendance: camp.attendance,
    timeZoneOf: () => Promise.resolve('UTC'),
  });

  return { camp, reports, classes, admin };
}

describe('staff reports: totals for the seeded camp', () => {
  it('enrolment by session counts enrolled and waitlisted places in active class days', async () => {
    const { reports, camp } = await build();
    const result = await reports.enrolmentBySession(camp.actor('staff'));

    const summer = result.rows.find(r => r.sessionName === 'Summer camp');
    const winter = result.rows.find(r => r.sessionName === 'Winter camp');
    expect(summer).toEqual({
      sessionName: 'Summer camp',
      sessionStatus: 'live',
      startsOn: '2027-07-01',
      endsOn: '2027-07-31',
      classDays: 2,
      enrolled: 3,
      waitlisted: 1,
    });
    expect(winter).toMatchObject({ sessionStatus: 'draft', classDays: 1, enrolled: 0, waitlisted: 0 });
  });

  it('attendance by day counts check-ins and check-outs per camp-local day', async () => {
    const { reports, camp } = await build();
    const result = await reports.attendanceByDay(camp.actor('staff'), FILTER);

    expect(result.rows).toEqual([
      { day: '2027-07-10', checkIns: 2, checkOuts: 1 },
      { day: '2027-07-11', checkIns: 1, checkOuts: 1 },
    ]);
    expect(result.csv).toBe('Day,Check-ins,Checked out\r\n2027-07-10,2,1\r\n2027-07-11,1,1\r\n');
  });

  it('capacity by class shows capacity, seats, waitlist and places left for each active class day', async () => {
    const { reports, camp } = await build();
    const result = await reports.capacityByClass(camp.actor('staff'));

    const robotics = result.rows.find(r => r.className === 'Robotics, "Pro"');
    const painting = result.rows.find(r => r.className === 'Painting');
    const art = result.rows.find(r => r.className === 'Art');
    expect(robotics).toMatchObject({ capacity: 2, enrolled: 2, waitlisted: 1, placesLeft: 0 });
    expect(painting).toMatchObject({ capacity: 10, enrolled: 1, waitlisted: 0, placesLeft: 9 });
    expect(art).toMatchObject({ sessionName: 'Winter camp', capacity: 10, enrolled: 0, placesLeft: 10 });
    expect(result.rows).toHaveLength(3);
  });

  it('the CSV escapes commas and quotes in a class name (RFC 4180)', async () => {
    const { reports, camp } = await build();
    const result = await reports.capacityByClass(camp.actor('staff'));

    expect(result.csv.split('\r\n')[0]).toBe(
      'Session,Class,Location,Starts,Ends,Capacity,Enrolled,Waitlisted,Places left',
    );
    // The name holds a comma and two quotes: it is wrapped in quotes, and each inner quote is doubled.
    expect(result.csv).toContain('Summer camp,"Robotics, ""Pro""",Lab 1,');
  });
});

describe('staff reports: who may read them', () => {
  it('refuses a viewer on all three reports', async () => {
    const { reports, camp } = await build();
    const viewer = camp.actor('viewer');

    const enrolment = await thrown(() => reports.enrolmentBySession(viewer));
    const attendance = await thrown(() => reports.attendanceByDay(viewer, FILTER));
    const capacity = await thrown(() => reports.capacityByClass(viewer));
    expect(enrolment.statusCode).toBe(403);
    expect(attendance.statusCode).toBe(403);
    expect(capacity.statusCode).toBe(403);
  });

  it('refuses an instructor on all three reports, even though they can see their own classes', async () => {
    const { reports, camp } = await build();
    const teacher = camp.actor('teacher');

    const enrolment = await thrown(() => reports.enrolmentBySession(teacher));
    const attendance = await thrown(() => reports.attendanceByDay(teacher, FILTER));
    const capacity = await thrown(() => reports.capacityByClass(teacher));
    expect(enrolment.statusCode).toBe(403);
    expect(attendance.statusCode).toBe(403);
    expect(capacity.statusCode).toBe(403);
  });
});
