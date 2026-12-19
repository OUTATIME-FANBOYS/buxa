import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '@buxa/db';
import { PgClassRepository } from './PgClassRepository';
import { createClassService } from './ClassService';

// Phase 6 exit test on real Postgres: an instructor reads only the roster of a class it instructs, and the rows carry names and ages
// only. The campers are stored with an email and a phone (made-up); neither may appear. Camp day is 10 July 2027 (UTC).
const url = process.env.DATABASE_URL;
describe.skipIf(!url)('instructor roster on Postgres', () => {
  const pool = new pg.Pool({ connectionString: url });
  const classes = createClassService({
    repo: new PgClassRepository(pool),
    timezoneOf: () => Promise.resolve('UTC'),
    clock: () => new Date('2027-07-10T09:00:00Z'),
  });
  const tag = Math.random().toString(36).slice(2, 8);
  let orgId = '';
  let teacherUser = '';
  let mineId = '';
  let otherId = '';
  let kimId = '';
  let moId = '';

  beforeAll(async () => {
    await migrate(pool);
    orgId = (
      await pool.query<{ id: string }>(`INSERT INTO orgs(name, slug) VALUES ('Roster camp', $1) RETURNING id`, [
        `roster-${tag}`,
      ])
    ).rows[0].id;
    teacherUser = (
      await pool.query<{ id: string }>(`INSERT INTO users(email, name) VALUES ($1, 'Test') RETURNING id`, [
        `teacher-${tag}@t.test`,
      ])
    ).rows[0].id;
    await pool.query(`INSERT INTO org_members(org_id, user_id, role) VALUES ($1, $2, 'viewer')`, [orgId, teacherUser]);
    const parent = (
      await pool.query<{ id: string }>(
        `INSERT INTO sessions (org_id, name, default_capacity) VALUES ($1, 'July', 5) RETURNING id`,
        [orgId],
      )
    ).rows[0].id;
    const meeting = async (location: string) =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO class_meetings (org_id, session_id, starts_at, ends_at, location, capacity, ratio_campers, ratio_instructors)
           VALUES ($1, $2, '2027-07-10T09:00:00Z', '2027-07-10T12:00:00Z', $3, 10, 8, 1) RETURNING id`,
          [orgId, parent, location],
        )
      ).rows[0].id;
    mineId = await meeting('Lake');
    otherId = await meeting('Hall');
    const person = async (given: string, dob: string, userId: string | null = null) =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO people (org_id, given_name, family_name, user_id, date_of_birth, phone, email)
           VALUES ($1, $2, 'Camp', $3, $4, '+1 555 0142', $5) RETURNING id`,
          [orgId, given, userId, dob, `${given.toLowerCase()}.camp@example.test`],
        )
      ).rows[0].id;
    const teacherPerson = await person('Tess', '1985-06-15', teacherUser);
    await pool.query(`INSERT INTO person_roles (org_id, person_id, role) VALUES ($1, $2, 'instructor')`, [
      orgId,
      teacherPerson,
    ]);
    await pool.query(`INSERT INTO session_instructors (org_id, class_meeting_id, person_id) VALUES ($1, $2, $3)`, [
      orgId,
      mineId,
      teacherPerson,
    ]);
    kimId = await person('Kim', '2017-03-01');
    moId = await person('Mo', '2016-02-02');
    for (const [classId, camperId] of [
      [mineId, kimId],
      [otherId, moId],
    ]) {
      await pool.query(
        `INSERT INTO enrolments (org_id, class_meeting_id, person_id, status) VALUES ($1, $2, $3, 'enrolled')`,
        [orgId, classId, camperId],
      );
    }
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = $1', [orgId]).catch(() => {});
    await pool.query('DELETE FROM users WHERE id = $1', [teacherUser]).catch(() => {});
    await pool.end();
  });

  const teacher = () => ({ userId: teacherUser, orgId, role: 'viewer' as const, instructor: true });

  it('returns the roster of its own class as camperId, name and age only', async () => {
    const roster = await classes.listMyRoster(teacher(), mineId);

    expect(roster).toEqual([{ camperId: kimId, name: 'Kim Camp', age: 10 }]);
    expect(Object.keys(roster[0]).sort()).toEqual(['age', 'camperId', 'name']);
    expect(JSON.stringify(roster)).not.toMatch(/example\.test|555 0142/);
  });

  it("refuses another class's roster (403), and the refusal names no camper", async () => {
    const refused = await classes.listMyRoster(teacher(), otherId).catch((error: unknown) => error);

    expect(refused).toMatchObject({ statusCode: 403 });
    expect((refused as Error).message).not.toContain('Mo Camp');
  });

  it('cannot open another class, or list its enrolments, through the service', async () => {
    await expect(classes.getClass(teacher(), otherId)).rejects.toMatchObject({ statusCode: 403 });
    await expect(classes.listEnrolments(teacher(), otherId)).rejects.toMatchObject({ statusCode: 403 });
  });
});
