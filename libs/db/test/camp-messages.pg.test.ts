import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '../src';
import { memberOf } from './support';

/*
 * Camp messages against a real database (migration 0035). Every statement runs as the restricted request role through withOrg, so
 * row-level security decides: only an admin or owner posts, a message reaches only the audience it names, and a camp never reads
 * another camp's messages. Needs DATABASE_URL.
 */
const url = process.env.DATABASE_URL;

describe.skipIf(!url)('camp messages: audience and posting (migration 0035)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  let campA = '';
  let campB = '';
  let owner = '';
  let admin = '';
  let staff = '';
  let teacher = '';
  let guardian = '';
  let plain = '';
  let outsider = '';
  let classX = '';
  let messageInstructors = '';
  let messageGuardians = '';
  let messageClass = '';

  const as = <T>(userId: string, org: string, work: (db: pg.PoolClient) => Promise<T>) =>
    withOrg(pool, userId, org, work);

  /** Rows of camp_messages the user can read in the camp, as seen through row-level security. */
  const visibleTitles = (userId: string, org: string) =>
    as(userId, org, async db => {
      const { rows } = await db.query<{ title: string }>('SELECT title FROM camp_messages ORDER BY title');

      return rows.map(r => r.title);
    });

  const post = (userId: string, org: string, title: string, audienceKind: string, audienceValue: string) =>
    as(userId, org, db =>
      db.query(
        `INSERT INTO camp_messages (org_id, title, body, audience_kind, audience_value, author_user_id)
         VALUES ($1, $2, 'Plain text.', $3, $4, $5)`,
        [org, title, audienceKind, audienceValue, userId],
      ),
    );

  beforeAll(async () => {
    await migrate(pool);
    const orgs = await pool.query<{ id: string }>(
      `INSERT INTO orgs (name, slug, timezone) VALUES ('Msg A', $1, 'Australia/Sydney'), ('Msg B', $2, 'Australia/Sydney') RETURNING id`,
      [`msg-a-${tag}`, `msg-b-${tag}`],
    );
    [campA, campB] = orgs.rows.map(r => r.id);
    owner = await memberOf(pool, campA, 'owner');
    admin = await memberOf(pool, campA, 'admin');
    staff = await memberOf(pool, campA, 'staff');
    teacher = await memberOf(pool, campA, 'viewer');
    guardian = await memberOf(pool, campA, 'viewer');
    plain = await memberOf(pool, campA, 'viewer');
    outsider = await memberOf(pool, campB, 'viewer');

    // The teacher's person holds the instructor role and is assigned to a meeting of class X. The guardian's person is a guardian.
    const sessionRow = await pool.query<{ id: string }>(
      `INSERT INTO sessions (org_id, name) VALUES ($1, 'Term') RETURNING id`,
      [campA],
    );
    const klass = await pool.query<{ id: string }>(
      `INSERT INTO classes (org_id, session_id, name, capacity, location, weekdays, series_starts_at, series_ends_at)
       VALUES ($1, $2, 'Pottery', 10, 'Room 1', '{1}', '2026-01-05', '2026-12-31') RETURNING id`,
      [campA, sessionRow.rows[0].id],
    );
    classX = klass.rows[0].id;
    const meeting = await pool.query<{ id: string }>(
      `INSERT INTO class_meetings (org_id, session_id, class_id, starts_at, ends_at, location, capacity)
       VALUES ($1, $2, $3, '2026-02-02 09:00+11', '2026-02-02 10:00+11', 'Room 1', 10) RETURNING id`,
      [campA, sessionRow.rows[0].id, classX],
    );
    const teacherPerson = await pool.query<{ id: string }>(
      `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone, user_id)
       VALUES ($1, 'Tess', 'Teacher', '1985-06-15', '+1 555 0100', $2) RETURNING id`,
      [campA, teacher],
    );
    await pool.query(`INSERT INTO person_roles (org_id, person_id, role) VALUES ($1, $2, 'instructor')`, [
      campA,
      teacherPerson.rows[0].id,
    ]);
    await pool.query(`INSERT INTO session_instructors (org_id, class_meeting_id, person_id) VALUES ($1, $2, $3)`, [
      campA,
      meeting.rows[0].id,
      teacherPerson.rows[0].id,
    ]);

    const guardianPerson = await pool.query<{ id: string }>(
      `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone, user_id)
       VALUES ($1, 'Gil', 'Guardian', '1980-01-01', '+1 555 0101', $2) RETURNING id`,
      [campA, guardian],
    );
    await pool.query(`INSERT INTO guardian_logins (org_id, user_id, person_id) VALUES ($1, $2, $3)`, [
      campA,
      guardian,
      guardianPerson.rows[0].id,
    ]);

    // The owner posts one message to each audience, so the reads below have something to filter.
    await post(owner, campA, 'For teachers', 'role', 'instructor');
    await post(owner, campA, 'For parents', 'role', 'guardian');
    await post(owner, campA, 'For class X', 'class', classX);
    messageInstructors = 'For teachers';
    messageGuardians = 'For parents';
    messageClass = 'For class X';
  });

  afterAll(async () => {
    await pool.end();
  });

  it('an owner and an admin can post as themselves', async () => {
    await expect(post(owner, campA, 'Owner note', 'role', 'guardian')).resolves.toBeDefined();
    await expect(post(admin, campA, 'Admin note', 'role', 'guardian')).resolves.toBeDefined();
  });

  it('staff, a teacher and a guardian cannot post', async () => {
    for (const denied of [staff, teacher, guardian]) {
      await expect(post(denied, campA, 'Not allowed', 'role', 'guardian')).rejects.toThrow(
        /row-level security|permission denied/,
      );
    }
  });

  it('an admin cannot post as someone else', async () => {
    await expect(
      as(admin, campA, db =>
        db.query(
          `INSERT INTO camp_messages (org_id, title, body, audience_kind, audience_value, author_user_id)
           VALUES ($1, 'Forged', 'Plain text.', 'role', 'guardian', $2)`,
          [campA, owner],
        ),
      ),
    ).rejects.toThrow(/row-level security|permission denied/);
  });

  it('the database refuses a title over 120 characters and a body over 2000', async () => {
    await expect(post(owner, campA, 'x'.repeat(121), 'role', 'guardian')).rejects.toThrow(/camp_messages_title_check/);
    await expect(
      as(owner, campA, db =>
        db.query(
          `INSERT INTO camp_messages (org_id, title, body, audience_kind, audience_value, author_user_id)
           VALUES ($1, 'Long', $2, 'role', 'guardian', $3)`,
          [campA, 'b'.repeat(2001), owner],
        ),
      ),
    ).rejects.toThrow(/camp_messages_body_check/);
  });

  it('a teacher sees the instructor message and their class message, not the guardian one', async () => {
    expect(await visibleTitles(teacher, campA)).toEqual([messageClass, messageInstructors].sort());
  });

  it('a guardian sees only the guardian message', async () => {
    expect(await visibleTitles(guardian, campA)).toEqual(expect.arrayContaining([messageGuardians]));
    const titles = await visibleTitles(guardian, campA);
    expect(titles).not.toContain(messageInstructors);
    expect(titles).not.toContain(messageClass);
  });

  it('a plain viewer with no link sees no message', async () => {
    expect(await visibleTitles(plain, campA)).toEqual([]);
  });

  it('staff and admins read every message in their camp', async () => {
    const titles = await visibleTitles(staff, campA);
    expect(titles).toEqual(expect.arrayContaining([messageInstructors, messageGuardians, messageClass]));
  });

  it('a viewer in another camp sees nothing from this camp', async () => {
    expect(await visibleTitles(outsider, campB)).toEqual([]);
    expect(await visibleTitles(owner, campB)).toEqual([]);
  });

  it('messages cannot be changed or deleted by anyone', async () => {
    // There is no UPDATE or DELETE grant or policy: the database either refuses the statement or matches no row.
    const changed = await as(owner, campA, db =>
      db.query(`UPDATE camp_messages SET title = 'Changed' WHERE org_id = $1`, [campA]).then(
        r => r.rowCount,
        () => -1,
      ),
    );
    expect(changed).toBeLessThanOrEqual(0);
    const deleted = await as(owner, campA, db =>
      db.query(`DELETE FROM camp_messages WHERE org_id = $1`, [campA]).then(
        r => r.rowCount,
        () => -1,
      ),
    );
    expect(deleted).toBeLessThanOrEqual(0);
    expect(await visibleTitles(staff, campA)).toEqual(
      expect.arrayContaining([messageInstructors, messageGuardians, messageClass]),
    );
  });

  it('a user reads and writes only their own read marker', async () => {
    await as(teacher, campA, db =>
      db.query(
        `INSERT INTO camp_message_reads (org_id, user_id, last_seen_at) VALUES ($1, $2, now())
         ON CONFLICT (org_id, user_id) DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at`,
        [campA, teacher],
      ),
    );
    const other = await as(plain, campA, db =>
      db.query(`SELECT user_id FROM camp_message_reads WHERE user_id = $1`, [teacher]),
    );
    expect(other.rows).toHaveLength(0);
    await expect(
      as(plain, campA, db =>
        db.query(`INSERT INTO camp_message_reads (org_id, user_id, last_seen_at) VALUES ($1, $2, now())`, [
          campA,
          teacher,
        ]),
      ),
    ).rejects.toThrow(/row-level security|permission denied/);
  });
});
