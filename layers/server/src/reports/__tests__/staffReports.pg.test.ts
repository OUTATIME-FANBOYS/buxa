import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import type { AttendanceFilter } from '@buxa/contracts';
import type { Actor } from '@buxa/domain';
import { createAttendanceService } from '../../attendance/createAttendanceService';
import { createClassService } from '../../classes/ClassService';
import {
  createClassFixture,
  enrolRule,
  makeSession,
  sessionInput,
  type ClassFixture,
} from '../../classes/__tests__/pgClassFixture';
import { enrolAsBuyer } from '../../classes/__tests__/membershipFixture';
import { createPgRepositories } from '../../shared/repositories';
import { thrown } from '../../shared/__tests__/support';
import { attendanceByDayCsv, capacityByClassCsv, enrolmentBySessionCsv } from '../reportCsv';
import { createStaffReports, type StaffReports } from '../StaffReports';
import { classAttendanceReport } from '../PgClassAttendance';

/*
 * Phase 6 exit test: each report's totals match the database for a seeded test camp. The camp is written through the real Postgres
 * repositories, the three reports are read through the real services, and every total is compared with a count taken by direct SQL
 * on the same rows. The camp is in Sydney (UTC+10), and one visit is placed so its camp-local day differs from its UTC day.
 * Runs only with DATABASE_URL, on a migrated database.
 */

const url = process.env.DATABASE_URL;
const ZONE = 'Australia/Sydney';
const FILTER: AttendanceFilter = { from: '2027-07-01', to: '2027-07-31' };

describe.skipIf(!url)('staff reports: totals match the database (Postgres)', () => {
  const pool = new pg.Pool({ connectionString: url });
  beforeAll(async () => {
    await migrate(pool);
  });
  afterAll(async () => {
    await pool.end();
  });

  let fx: ClassFixture;
  let reports: StaffReports;
  let staff: Actor;
  beforeEach(async () => {
    fx = await createClassFixture(pool);
    staff = { ...fx.actor, role: 'staff' };
    const repos = createPgRepositories(pool);
    const clock = () => new Date('2027-07-20T00:00:00Z');
    reports = createStaffReports({
      classes: createClassService({ repo: repos.classes, timezoneOf: () => Promise.resolve(ZONE), clock }),
      attendance: createAttendanceService({
        attendance: repos.attendance,
        classes: repos.classes,
        groups: repos.groups,
        people: repos.people,
        memberships: repos.memberships,
        orgs: repos.orgs,
        clock,
      }),
      timeZoneOf: () => Promise.resolve(ZONE),
    });
    await seedCamp();
  });
  afterEach(async () => {
    await fx.close();
  });

  /**
   * Two live sessions. Robotics (capacity 2): two enrolled, one waitlisted, one cancelled. Painting (capacity 10): one enrolled.
   * Art, in the second session: nobody. Four visits on three Sydney days; the 20:00 UTC check-in falls on the next Sydney day.
   */
  async function seedCamp(): Promise<void> {
    const summer = await makeSession(fx.repo, fx.actor, { name: 'Summer camp' });
    const winter = await makeSession(fx.repo, fx.actor, { name: 'Winter camp' });
    const robotics = await fx.repo.addClass(
      fx.actor,
      summer.id,
      sessionInput(9, 12, { name: 'Robotics', capacity: 2 }),
    );
    const painting = await fx.repo.addClass(
      fx.actor,
      summer.id,
      sessionInput(13, 15, { name: 'Painting', capacity: 10, location: 'Studio' }),
    );
    await fx.repo.addClass(fx.actor, winter.id, sessionInput(9, 12, { name: 'Art', capacity: 10, location: 'Room 9' }));

    const people: string[] = [];
    for (const name of ['Kim', 'Mo', 'Ben', 'Cy', 'Di']) {
      people.push(await fx.addPerson(fx.orgA, '2016-03-01', name));
    }
    const [kim, mo, ben, cy, di] = people;
    const enrol = (classId: string, camperId: string, waitlistIfFull = false) =>
      enrolAsBuyer(pool, fx.repo, fx.actor, { classId, camperId }, enrolRule({ waitlistIfFull }));
    await enrol(robotics.id, kim);
    await enrol(robotics.id, ben);
    await enrol(robotics.id, cy, true);
    const dropped = await enrol(robotics.id, di, true);
    await fx.repo.cancelEnrolment(fx.actor, dropped.id, null);
    await enrol(painting.id, mo);

    const visit = {
      method: 'manual' as const,
      overrideReason: null,
      note: null,
      sessionId: null,
      sessionUnassigned: false,
    };
    const out = { collectedByPersonId: null, overrideReason: null, note: null };
    const attendance = createPgRepositories(pool).attendance;
    await attendance.checkIn(fx.actor, { ...visit, personId: kim, at: '2027-07-09T23:00:00Z' }); // 10 July in Sydney
    await attendance.checkOut(fx.actor, { ...out, personId: kim, at: '2027-07-10T05:00:00Z' });
    await attendance.checkIn(fx.actor, { ...visit, personId: mo, at: '2027-07-10T00:30:00Z' }); // 10 July, still on site
    await attendance.checkIn(fx.actor, { ...visit, personId: ben, at: '2027-07-10T20:00:00Z' }); // 11 July in Sydney
    await attendance.checkOut(fx.actor, { ...out, personId: ben, at: '2027-07-11T04:00:00Z' });
    await attendance.checkIn(fx.actor, { ...visit, personId: cy, at: '2027-07-12T00:00:00Z' }); // 12 July
    await attendance.checkOut(fx.actor, { ...out, personId: cy, at: '2027-07-12T05:00:00Z' });
  }

  /** Runs a read as the camp, under row-level security, the way the services do. */
  const sql = <T extends pg.QueryResultRow>(text: string) =>
    withOrg(pool, fx.actor.userId, fx.orgA, async db => (await db.query<T>(text, [fx.orgA])).rows);

  it('enrolment by session: enrolled and waitlisted match the enrolments table, per session', async () => {
    const counted = await sql<{ name: string; days: number; enrolled: number; waitlisted: number }>(
      `SELECT p.name, count(DISTINCT m.id)::int AS days,
              count(e.id) FILTER (WHERE e.status = 'enrolled')::int AS enrolled,
              count(e.id) FILTER (WHERE e.status = 'waitlisted')::int AS waitlisted
         FROM sessions p
         LEFT JOIN class_meetings m ON m.session_id = p.id AND m.status = 'active'
         LEFT JOIN enrolments e ON e.class_meeting_id = m.id
        WHERE p.org_id = $1 GROUP BY p.id, p.name`,
    );
    const { rows, csv } = await reports.enrolmentBySession(staff);

    expect(counted).toHaveLength(2);
    expect(rows).toHaveLength(2);
    for (const expected of counted) {
      expect(rows.find(r => r.sessionName === expected.name)).toMatchObject({
        classDays: expected.days,
        enrolled: expected.enrolled,
        waitlisted: expected.waitlisted,
      });
    }
    expect(rows.find(r => r.sessionName === 'Summer camp')).toMatchObject({ classDays: 2, enrolled: 3, waitlisted: 1 });
    expect(csv).toBe(enrolmentBySessionCsv(rows));
    expect(csv.split('\r\n')).toHaveLength(rows.length + 2); // header, one line per row, and the closing break
  });

  it('attendance by day: check-ins and check-outs match check_ins grouped by the camp-local day', async () => {
    const counted = await sql<{ day: string; check_ins: number; check_outs: number }>(
      `SELECT to_char((checked_in_at AT TIME ZONE '${ZONE}')::date, 'YYYY-MM-DD') AS day, count(*)::int AS check_ins,
              count(checked_out_at)::int AS check_outs
         FROM check_ins WHERE org_id = $1 GROUP BY 1 ORDER BY 1`,
    );
    const { rows, csv } = await reports.attendanceByDay(staff, FILTER);

    expect(rows).toEqual(counted.map(c => ({ day: c.day, checkIns: c.check_ins, checkOuts: c.check_outs })));
    expect(rows).toEqual([
      { day: '2027-07-10', checkIns: 2, checkOuts: 1 },
      { day: '2027-07-11', checkIns: 1, checkOuts: 1 },
      { day: '2027-07-12', checkIns: 1, checkOuts: 1 },
    ]);
    expect(csv).toBe(attendanceByDayCsv(rows));
  });

  it('capacity by class: capacity, enrolled, waitlisted and places left match the database for every active class', async () => {
    const counted = await sql<{
      name: string;
      session_name: string;
      capacity: number;
      enrolled: number;
      waitlisted: number;
    }>(
      `SELECT m.name, p.name AS session_name, m.capacity,
              (SELECT count(*)::int FROM enrolments e WHERE e.class_id = m.class_id AND e.status = 'enrolled') AS enrolled,
              (SELECT count(*)::int FROM enrolments e WHERE e.class_id = m.class_id AND e.status = 'waitlisted') AS waitlisted
         FROM class_meetings m JOIN sessions p ON p.id = m.session_id
        WHERE m.org_id = $1 AND m.status = 'active'`,
    );
    const { rows, csv } = await reports.capacityByClass(staff);

    expect(rows).toHaveLength(counted.length);
    expect(counted).toHaveLength(3);
    for (const expected of counted) {
      expect(rows.find(r => r.className === expected.name && r.sessionName === expected.session_name)).toMatchObject({
        capacity: expected.capacity,
        enrolled: expected.enrolled,
        waitlisted: expected.waitlisted,
        placesLeft: Math.max(expected.capacity - expected.enrolled, 0),
      });
    }
    expect(rows.find(r => r.className === 'Robotics')).toMatchObject({
      capacity: 2,
      enrolled: 2,
      waitlisted: 1,
      placesLeft: 0,
    });
    expect(csv).toBe(capacityByClassCsv(rows));
  });

  it('class attendance: scheduled and recorded counts come from the participation and attendance tables', async () => {
    const all: AttendanceFilter = { from: '2000-01-01', to: '2999-12-31' };
    const before = (await classAttendanceReport(pool, staff, all)).rows;
    // Art has nobody scheduled, so it has no line. Waitlisted and cancelled places are not scheduled.
    expect(before.map(r => [r.className, r.scheduled, r.present, r.notRecorded])).toEqual([
      ['Robotics', 2, 0, 2],
      ['Painting', 1, 0, 1],
    ]);

    await pool.query(
      `INSERT INTO meeting_attendance (org_id, meeting_id, person_id, status)
       SELECT mp.org_id, mp.meeting_id, mp.person_id, 'present' FROM meeting_participants mp
         JOIN class_meetings m ON m.id = mp.meeting_id WHERE mp.org_id = $1 AND m.name = 'Painting'`,
      [fx.orgA],
    );
    const painting = (await classAttendanceReport(pool, staff, all)).rows.find(r => r.className === 'Painting');
    expect(painting).toMatchObject({ scheduled: 1, present: 1, absent: 0, excused: 0, notRecorded: 0 });
    for (const actor of [
      { ...fx.actor, role: 'viewer' as const },
      { ...fx.actor, role: 'viewer' as const, instructor: true },
    ]) {
      expect((await thrown(() => classAttendanceReport(pool, actor, all))).statusCode).toBe(403);
    }
  });

  it('refuses a viewer and an instructor on all three reports', async () => {
    for (const actor of [
      { ...fx.actor, role: 'viewer' as const },
      { ...fx.actor, role: 'viewer' as const, instructor: true },
    ]) {
      expect((await thrown(() => reports.enrolmentBySession(actor))).statusCode).toBe(403);
      expect((await thrown(() => reports.attendanceByDay(actor, FILTER))).statusCode).toBe(403);
      expect((await thrown(() => reports.capacityByClass(actor))).statusCode).toBe(403);
    }
  });
});
