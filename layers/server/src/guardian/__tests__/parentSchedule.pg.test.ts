import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import { childSchedule } from '../guardianPortal';

/*
 * The guardian's schedule: the class meetings a child is scheduled in (meeting_participants), read through row-level security as the
 * restricted app role. Enrolling in a class schedules every day of it.
 * A guardian linked to the child's household sees them; a login with no guardian link sees none. Runs against the database in
 * DATABASE_URL, and is skipped without one.
 */

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('guardian schedule: enrolled class meetings', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  let camp = '';
  let owner = '';
  let guardianUser = '';
  let noLinkUser = '';
  let child = '';
  let laterMeeting = '';
  let earlierMeeting = '';

  beforeAll(async () => {
    await migrate(pool);
    camp = (
      await pool.query<{ id: string }>(
        `INSERT INTO orgs (name, slug, timezone) VALUES ('Schedule', $1, 'Australia/Sydney') RETURNING id`,
        [`schedule-${tag}`],
      )
    ).rows[0].id;
    const users = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) SELECT 'sched-' || $1 || '-' || n || '@example.test', 'u' || n FROM generate_series(1, 3) n RETURNING id`,
      [tag],
    );
    [owner, guardianUser, noLinkUser] = users.rows.map(r => r.id);
    await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner')`, [camp, owner]);

    await withOrg(pool, owner, camp, async db => {
      const guardian = (
        await db.query<{ id: string }>(
          `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone) VALUES (current_org(), 'Gina', 'Guardian', '1985-06-15', '+1 555 0100') RETURNING id`,
        )
      ).rows[0].id;
      child = (
        await db.query<{ id: string }>(
          `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone) VALUES (current_org(), 'Cam', 'Camper', '2015-03-04', '+1 555 0101') RETURNING id`,
        )
      ).rows[0].id;
      const household = (
        await db.query<{ id: string }>(
          `INSERT INTO households (org_id, name) VALUES (current_org(), 'Schedule family') RETURNING id`,
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian) VALUES
           (current_org(), $1, $2, 'Parent', true), (current_org(), $1, $3, 'Child', false)`,
        [household, guardian, child],
      );
      const session = (
        await db.query<{ id: string }>(
          `INSERT INTO sessions (org_id, name) VALUES (current_org(), 'Summer 2027') RETURNING id`,
        )
      ).rows[0].id;
      const klass = (
        await db.query<{ id: string }>(
          `INSERT INTO classes (org_id, session_id, name, location, capacity, weekdays, series_starts_at, series_ends_at)
           VALUES (current_org(), $1, 'Pottery', 'Studio 2', 10, ARRAY[1]::smallint[], '2027-07-05T00:00:00Z', '2027-07-09T00:00:00Z') RETURNING id`,
          [session],
        )
      ).rows[0].id;
      // A second class in the same session: a child can hold one enrolment per class, so two meetings need two classes.
      const klass2 = (
        await db.query<{ id: string }>(
          `INSERT INTO classes (org_id, session_id, name, location, capacity, weekdays, series_starts_at, series_ends_at)
           VALUES (current_org(), $1, 'Painting', 'Studio 3', 10, ARRAY[2]::smallint[], '2027-07-05T00:00:00Z', '2027-07-09T00:00:00Z') RETURNING id`,
          [session],
        )
      ).rows[0].id;
      // A meeting in each class the child is enrolled in, inserted out of order, then a second day of Pottery and a class the child
      // is not enrolled in.
      laterMeeting = (
        await db.query<{ id: string }>(
          `INSERT INTO class_meetings (org_id, session_id, class_id, starts_at, ends_at, location, capacity)
           VALUES (current_org(), $1, $2, '2027-07-06T09:00:00Z', '2027-07-06T10:00:00Z', 'Studio 2', 10) RETURNING id`,
          [session, klass],
        )
      ).rows[0].id;
      earlierMeeting = (
        await db.query<{ id: string }>(
          `INSERT INTO class_meetings (org_id, session_id, class_id, starts_at, ends_at, location, capacity)
           VALUES (current_org(), $1, $2, '2027-07-05T09:00:00Z', '2027-07-05T10:00:00Z', 'Studio 3', 10) RETURNING id`,
          [session, klass2],
        )
      ).rows[0].id;
      for (const [meeting, cls] of [
        [laterMeeting, klass],
        [earlierMeeting, klass2],
      ] as const) {
        await db.query(
          `INSERT INTO enrolments (org_id, class_meeting_id, class_id, person_id, status) VALUES (current_org(), $1, $2, $3, 'enrolled')`,
          [meeting, cls, child],
        );
      }
      // Added after the enrolment: the child is scheduled in it too.
      await db.query(
        `INSERT INTO class_meetings (org_id, session_id, class_id, starts_at, ends_at, location, capacity)
         VALUES (current_org(), $1, $2, '2027-07-07T09:00:00Z', '2027-07-07T10:00:00Z', 'Studio 2', 10)`,
        [session, klass],
      );
      // A class nobody is enrolled in: it must not appear for the child.
      await db.query(
        `INSERT INTO class_meetings (org_id, session_id, name, starts_at, ends_at, location, capacity)
         VALUES (current_org(), $1, 'Archery', '2027-07-08T09:00:00Z', '2027-07-08T10:00:00Z', 'Field', 10)`,
        [session],
      );
    });

    await pool.query(
      `INSERT INTO guardian_logins (org_id, user_id, person_id) SELECT $1, $2, id FROM people WHERE org_id = $1 AND given_name = 'Gina'`,
      [camp, guardianUser],
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  it("shows the guardian every day of the child's classes, soonest first", async () => {
    const schedule = await childSchedule(pool, guardianUser, camp, child);

    expect(schedule.map(s => s.startsAt)).toEqual([
      '2027-07-05T09:00:00.000Z',
      '2027-07-06T09:00:00.000Z',
      '2027-07-07T09:00:00.000Z',
    ]);
    expect(schedule[0]).toMatchObject({ className: 'Painting', location: 'Studio 3', sessionName: 'Summer 2027' });
    expect(schedule[1]).toMatchObject({ className: 'Pottery', location: 'Studio 2', sessionName: 'Summer 2027' });
  });

  it('shows a login with no guardian link nothing for the child', async () => {
    const schedule = await childSchedule(pool, noLinkUser, camp, child);

    expect(schedule).toEqual([]);
  });

  it('drops the days of a place that is cancelled', async () => {
    await pool.query(
      `UPDATE enrolments SET status = 'cancelled', cancelled_at = now()
        WHERE person_id = $1 AND class_meeting_id = $2`,
      [child, earlierMeeting],
    );

    const schedule = await childSchedule(pool, guardianUser, camp, child);

    expect(schedule.map(s => s.className)).toEqual(['Pottery', 'Pottery']);
  });
});
