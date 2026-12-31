import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';

/*
 * The parent portal access model (migration 0022; docs/specs/parent-portal.md; docs/adr/0003, point 1). A parent is a login linked to
 * one person (people.user_id). A parent sees a child only when the parent's person is a guardian of the child's household. Every
 * check here runs as the restricted app role through withOrg, so row-level security decides, not the app code.
 */

const url = process.env.DATABASE_URL;

const sha256 = (token: string) => createHash('sha256').update(token, 'utf8').digest();

describe.skipIf(!url)('parent portal: guardian access, badge and one-time link (migration 0022)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');

  // Camp A has two households. Camp B has one household, and the same child shape, so cross-camp reads can be checked.
  let campA = '';
  let campB = '';
  let owner = '';
  let staffA = '';
  let guardianUserA = '';
  let guardianUserB = '';
  let noLinkUser = '';
  let newParentUser = '';
  let guardianPersonA = '';
  let guardianPersonB = '';
  let childA = '';
  let childB = '';
  let childOtherCampB = '';
  let householdA = '';
  let householdB = '';
  let regA = '';
  let regB = '';
  let badgeCredentialA = '';
  const badgeCiphertextA = randomBytes(24);
  const badgeCiphertextB = randomBytes(24);
  const linkToken = randomBytes(32).toString('base64url');
  const expiredToken = randomBytes(32).toString('base64url');
  const newGuardianPerson = randomUUID();

  beforeAll(async () => {
    await migrate(pool);
    const orgs = await pool.query<{ id: string }>(
      `INSERT INTO orgs (name, slug, timezone) VALUES ('Parent A', $1, 'Australia/Sydney'), ('Parent B', $2, 'Australia/Sydney') RETURNING id`,
      [`parent-a-${tag}`, `parent-b-${tag}`],
    );
    [campA, campB] = orgs.rows.map(r => r.id);

    const users = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) SELECT 'pp-' || $1 || '-' || n || '@example.test', 'u' || n FROM generate_series(1, 6) n RETURNING id`,
      [tag],
    );
    [owner, staffA, guardianUserA, guardianUserB, noLinkUser, newParentUser] = users.rows.map(r => r.id);

    await pool.query(
      `INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'staff'), ($4, $2, 'owner')`,
      [campA, owner, staffA, campB],
    );

    // Camp A: household A (guardian A, child A) and household B (guardian B, child B). Camp B: a child in its own household.
    await withOrg(pool, owner, campA, async db => {
      householdA = (
        await db.query<{ id: string }>(
          `INSERT INTO households (org_id, name) VALUES ($1, 'Household A') RETURNING id`,
          [campA],
        )
      ).rows[0].id;
      householdB = (
        await db.query<{ id: string }>(
          `INSERT INTO households (org_id, name) VALUES ($1, 'Household B') RETURNING id`,
          [campA],
        )
      ).rows[0].id;
      guardianPersonA = await person(db, 'Ada', 'Guardian');
      guardianPersonB = await person(db, 'Bea', 'Guardian');
      childA = await person(db, 'Child', 'Alpha');
      childB = await person(db, 'Child', 'Bravo');
      await db.query(
        `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian, can_pickup) VALUES
           ($1, $2, $3, 'parent', true, true),
           ($1, $2, $4, 'child', false, false),
           ($1, $5, $6, 'parent', true, true),
           ($1, $5, $7, 'child', false, false)`,
        [campA, householdA, guardianPersonA, childA, householdB, guardianPersonB, childB],
      );

      const badge = await db.query<{ id: string }>(
        `INSERT INTO credentials (org_id, person_id, token_hash, token_ciphertext, token_iv, token_auth_tag)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [campA, childA, randomBytes(32), badgeCiphertextA, randomBytes(12), randomBytes(16)],
      );
      badgeCredentialA = badge.rows[0].id;
      await db.query(
        `INSERT INTO credentials (org_id, person_id, token_hash, token_ciphertext, token_iv, token_auth_tag)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [campA, childB, randomBytes(32), badgeCiphertextB, randomBytes(12), randomBytes(16)],
      );

      // A class with one enrolled child per household, and a registration per child that names the class.
      const session = await db.query<{ id: string }>(
        `INSERT INTO sessions (org_id, name) VALUES ($1, 'Term') RETURNING id`,
        [campA],
      );
      const klass = await db.query<{ id: string }>(
        `INSERT INTO classes (org_id, session_id, name, capacity, location, weekdays, series_starts_at, series_ends_at)
         VALUES ($1, $2, 'Pottery', 10, 'Room 1', '{1}', '2026-01-05', '2026-12-31') RETURNING id`,
        [campA, session.rows[0].id],
      );
      const meeting = await db.query<{ id: string }>(
        `INSERT INTO class_days (org_id, session_id, class_id, starts_at, ends_at, location, capacity)
         VALUES ($1, $2, $3, '2026-02-02 09:00+11', '2026-02-02 10:00+11', 'Room 1', 10) RETURNING id`,
        [campA, session.rows[0].id, klass.rows[0].id],
      );
      const enrolA = await enrol(db, klass.rows[0].id, meeting.rows[0].id, childA);
      const enrolB = await enrol(db, klass.rows[0].id, meeting.rows[0].id, childB);
      regA = await registration(db, klass.rows[0].id, meeting.rows[0].id, childA, enrolA);
      regB = await registration(db, klass.rows[0].id, meeting.rows[0].id, childB, enrolB);
      for (const reg of [regA, regB]) {
        await db.query(
          `INSERT INTO registration_files (org_id, registration_id, field_key, name, content_type, size_bytes, bytes)
           VALUES ($1, $2, 'medical_form', 'form.pdf', 'application/pdf', 4, convert_to('BXE1', 'UTF8') || decode(repeat('00', 93), 'hex'))`,
          [campA, reg],
        );
      }
      await db.query(
        `INSERT INTO check_ins (org_id, person_id, checked_in_at, method, checked_in_by) VALUES ($1, $2, now(), 'manual', $3)`,
        [campA, childA, owner],
      );
    });

    // Camp B: one child that only camp B can see.
    childOtherCampB = await withOrg(pool, owner, campB, async db => person(db, 'Other', 'Camp'));

    // The parent logins: each guardian's login is linked to that guardian's person (the one-time link path is tested below).
    await pool.query(`INSERT INTO guardian_logins (org_id, user_id, person_id) VALUES ($1, $2, $3), ($4, $5, $6)`, [
      campA,
      guardianUserA,
      guardianPersonA,
      campA,
      guardianUserB,
      guardianPersonB,
    ]);

    // A guardian link for a new guardian of household A, issued by staff, with one live and one expired token.
    await withOrg(pool, owner, campA, async db => {
      await db.query(
        `INSERT INTO people (id, org_id, given_name, family_name, date_of_birth, phone, email)
         VALUES ($1, $2, 'New', 'Guardian', '1980-01-01', '+1 555 0102', $3)`,
        [newGuardianPerson, campA, `pp-${tag}-6@example.test`],
      );
      await db.query(
        `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian, can_pickup)
         VALUES ($1, $2, $3, 'parent', true, true)`,
        [campA, householdA, newGuardianPerson],
      );
      await db.query(
        `INSERT INTO guardian_link_invites (org_id, person_id, token_hash, created_by) VALUES ($1, $2, $3, $4)`,
        [campA, newGuardianPerson, sha256(linkToken), owner],
      );
      await db.query(
        `INSERT INTO guardian_link_invites (org_id, person_id, token_hash, created_by, expires_at)
         VALUES ($1, $2, $3, $4, now() - interval '1 minute')`,
        [campA, newGuardianPerson, sha256(expiredToken), owner],
      );
    });
  });

  afterAll(async () => {
    await pool.end();
  });

  /** Fixture helper: a person in the camp. The login link is optional. */
  async function person(db: pg.PoolClient, given: string, family: string): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone)
       VALUES (current_org(), $1, $2, '2015-03-04', '+1 555 0103') RETURNING id`,
      [given, family],
    );

    return rows[0].id;
  }

  async function enrol(db: pg.PoolClient, classId: string, meetingId: string, personId: string): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO enrolments (org_id, class_id, class_day_id, person_id, status)
       VALUES (current_org(), $1, $2, $3, 'enrolled') RETURNING id`,
      [classId, meetingId, personId],
    );

    return rows[0].id;
  }

  async function registration(
    db: pg.PoolClient,
    classId: string,
    meetingId: string,
    personId: string,
    enrolmentId: string,
  ): Promise<string> {
    const form = await db.query<{ id: string }>(
      `INSERT INTO registration_forms (org_id, name, draft_name) VALUES (current_org(), 'Form', 'Form') RETURNING id`,
    );
    await db.query(
      `INSERT INTO registration_form_versions (org_id, form_id, version, fields) VALUES (current_org(), $1, 1, '[]'::jsonb)`,
      [form.rows[0].id],
    );
    const reg = await db.query<{ id: string }>(
      `INSERT INTO registrations (org_id, form_id, form_version, answers) VALUES (current_org(), $1, 1, '{}'::jsonb) RETURNING id`,
      [form.rows[0].id],
    );
    await db.query(
      `INSERT INTO registration_classes (org_id, registration_id, class_id, class_day_id, person_id, enrolment_id)
       VALUES (current_org(), $1, $2, $3, $4, $5)`,
      [reg.rows[0].id, classId, meetingId, personId, enrolmentId],
    );

    return reg.rows[0].id;
  }

  /** The people ids a login can read in a camp, as a sorted list. */
  const peopleVisibleTo = (userId: string | null, org: string) =>
    withOrg(pool, userId, org, async db => {
      const { rows } = await db.query<{ id: string }>('SELECT id FROM people ORDER BY id');

      return rows.map(r => r.id).sort();
    });

  it('a guardian sees their own child and nothing else in the same camp', async () => {
    expect(await peopleVisibleTo(guardianUserA, campA)).toEqual([childA]);
  });

  it('a guardian of household A cannot read household B, even in the same camp', async () => {
    const households = await withOrg(pool, guardianUserA, campA, async db => {
      const { rows } = await db.query<{ household_id: string }>('SELECT household_id FROM household_members');

      return rows.map(r => r.household_id);
    });
    expect(households).not.toContain(householdB);
    expect(households.every(h => h === householdA)).toBe(true);

    const bBadge = await withOrg(pool, guardianUserA, campA, async db => {
      const { rows } = await db.query('SELECT credential_id FROM buxa_guardian_badge_v1($1)', [childB]);

      return rows.length;
    });
    expect(bBadge).toBe(0);
  });

  it('a guardian of household B sees only the child of household B', async () => {
    expect(await peopleVisibleTo(guardianUserB, campA)).toEqual([childB]);
  });

  it('a parent login with no guardian link sees no children', async () => {
    expect(await peopleVisibleTo(noLinkUser, campA)).toEqual([]);

    const counts = await withOrg(pool, noLinkUser, campA, async db => {
      const enrolments = await db.query('SELECT id FROM enrolments');
      const checkIns = await db.query('SELECT id FROM check_ins');
      const files = await db.query('SELECT id FROM registration_files');
      const camps = await db.query('SELECT org_id FROM buxa_guardian_camps_v1()');

      return [enrolments.rowCount, checkIns.rowCount, files.rowCount, camps.rowCount];
    });
    expect(counts).toEqual([0, 0, 0, 0]);
  });

  it('a staff login keeps its staff access', async () => {
    const seen = await peopleVisibleTo(staffA, campA);
    expect(seen).toEqual(expect.arrayContaining([childA, childB, guardianPersonA, guardianPersonB]));
  });

  it('the parent path does not widen what a camp member sees, and a guardian sees nothing in another camp', async () => {
    expect(await peopleVisibleTo(guardianUserA, campB)).toEqual([]);
    expect(await peopleVisibleTo(guardianUserA, campB)).not.toContain(childOtherCampB);
    expect(await peopleVisibleTo(owner, campB)).toEqual([childOtherCampB]);
  });

  it('a parent cannot write to child records', async () => {
    const changed = await withOrg(pool, guardianUserA, campA, async db => {
      const update = await db.query(`UPDATE people SET given_name = 'Changed' WHERE id = $1`, [childA]);

      return update.rowCount;
    });
    expect(changed).toBe(0);

    await expect(
      withOrg(pool, guardianUserA, campA, db =>
        db.query(
          `INSERT INTO check_ins (org_id, person_id, checked_in_at, method) VALUES (current_org(), $1, now(), 'manual')`,
          [childA],
        ),
      ),
    ).rejects.toThrow(/row-level security|permission denied/);

    await expect(
      withOrg(pool, guardianUserA, campA, db =>
        db.query(
          `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone) VALUES (current_org(), 'X', 'Y', '2015-01-01', '+1 555 0104')`,
        ),
      ),
    ).rejects.toThrow(/row-level security|permission denied/);

    const deleted = await withOrg(pool, guardianUserA, campA, async db => {
      const del = await db.query(`DELETE FROM household_members WHERE person_id = $1`, [childA]);

      return del.rowCount;
    });
    expect(deleted).toBe(0);

    const stillThere = await withOrg(pool, owner, campA, async db => {
      const { rows } = await db.query<{ given_name: string }>('SELECT given_name FROM people WHERE id = $1', [childA]);

      return rows[0].given_name;
    });
    expect(stillThere).toBe('Child');
  });

  it('registration files are visible only for the parent child', async () => {
    const seen = await withOrg(pool, guardianUserA, campA, async db => {
      const { rows } = await db.query<{ registration_id: string }>('SELECT registration_id FROM registration_files');

      return rows.map(r => r.registration_id);
    });
    expect(seen).toEqual([regA]);
    expect(seen).not.toContain(regB);

    const bytes = await withOrg(pool, noLinkUser, campA, async db => {
      const { rows } = await db.query('SELECT bytes FROM registration_files');

      return rows.length;
    });
    expect(bytes).toBe(0);
  });

  it('a badge token decrypts only for that child', async () => {
    const forChild = await withOrg(pool, guardianUserA, campA, async db => {
      const { rows } = await db.query<{ credential_id: string; sealed_ciphertext: Buffer }>(
        'SELECT credential_id, sealed_ciphertext FROM buxa_guardian_badge_v1($1)',
        [childA],
      );

      return rows;
    });
    expect(forChild).toHaveLength(1);
    expect(forChild[0].credential_id).toBe(badgeCredentialA);
    expect(Buffer.from(forChild[0].sealed_ciphertext).equals(badgeCiphertextA)).toBe(true);

    const forOtherChild = await withOrg(pool, guardianUserA, campA, async db => {
      const { rows } = await db.query('SELECT credential_id FROM buxa_guardian_badge_v1($1)', [childB]);

      return rows.length;
    });
    expect(forOtherChild).toBe(0);

    await expect(
      withOrg(pool, guardianUserA, campA, db => db.query('SELECT token_ciphertext FROM credentials')),
    ).rejects.toThrow(/permission denied/);
  });

  it('a one-time guardian link adds the login to the person once, and only while it is valid', async () => {
    await expect(
      withOrg(pool, null, campA, db => db.query('SELECT * FROM buxa_accept_guardian_link_v1($1)', [sha256(linkToken)])),
    ).rejects.toThrow(/Sign in/);

    await expect(
      withOrg(pool, newParentUser, campA, db =>
        db.query('SELECT * FROM buxa_accept_guardian_link_v1($1)', [sha256(expiredToken)]),
      ),
    ).rejects.toThrow(/no longer valid/);

    const accepted = await withOrg(pool, newParentUser, campA, async db => {
      const { rows } = await db.query<{ guardian_person_id: string }>(
        'SELECT guardian_person_id FROM buxa_accept_guardian_link_v1($1)',
        [sha256(linkToken)],
      );

      return rows[0]?.guardian_person_id;
    });
    expect(accepted).toBe(newGuardianPerson);

    await expect(
      withOrg(pool, newParentUser, campA, db =>
        db.query('SELECT * FROM buxa_accept_guardian_link_v1($1)', [sha256(linkToken)]),
      ),
    ).rejects.toThrow(/no longer valid/);

    // The new guardian now sees child A through the same household rule, and no staff role.
    expect(await peopleVisibleTo(newParentUser, campA)).toEqual([childA]);
    const roles = await pool.query('SELECT role FROM org_members WHERE user_id = $1', [newParentUser]);
    expect(roles.rowCount).toBe(0);
  });
});
