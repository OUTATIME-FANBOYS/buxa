import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate, poolConfigFor, withOrg } from '../src';

/*
 * The four tenant link tables are keyed with org_id first (issue #502). This is an upgrade test: the database is built without
 * the Phase 7 migration, rows are written, and then it is applied on top of them.
 */

const url = process.env.DATABASE_URL;
const MIGRATION = '0003_phase7.sql';

const hash = (token: string) => createHash('sha256').update(token, 'utf8').digest();

describe.skipIf(!url)('camp-first keys: upgrading a database that holds data', () => {
  const tag = randomBytes(4).toString('hex');
  const dbName = `buxa_campkeys_${tag}`;
  const memberToken = randomBytes(32).toString('base64url');
  const projectToken = randomBytes(32).toString('base64url');
  const email = `tess-${tag}@example.test`;
  let root: pg.Pool;
  let pool: pg.Pool;
  let applied: string[] = [];
  let before: unknown;
  let org = '';
  let owner = '';
  let invitee = '';
  let person = '';
  let board = '';

  const one = async (sql: string, params: unknown[]): Promise<string> =>
    (await pool.query<{ id: string }>(sql, params)).rows[0].id;

  const rows = async () => {
    const tables = ['person_roles', 'session_instructors', 'project_members', 'registration_sessions'];
    const found = await Promise.all(tables.map(t => pool.query(`SELECT * FROM ${t} t ORDER BY t::text`)));

    return found.map(r => r.rows);
  };

  beforeAll(async () => {
    root = new pg.Pool(poolConfigFor(url!));
    root.on('error', () => {});
    await root.query(`CREATE DATABASE "${dbName}"`);
    const parsed = new URL(url!);
    parsed.pathname = `/${dbName}`;
    pool = new pg.Pool(poolConfigFor(parsed.toString()));
    pool.on('error', () => {});

    // Record it as done so the first run stops short of it.
    await pool.query('CREATE TABLE schema_migrations (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())');
    await pool.query('INSERT INTO schema_migrations(name) VALUES ($1)', [MIGRATION]);
    // Later migrations are never run here: this test reads the schema as the Phase 7 migration left it, under its old names,
    // and they need what comes after it.
    await pool.query(
      `INSERT INTO schema_migrations(name) VALUES ('0004_one_name_each.sql'), ('0005_instructor_access.sql'), ('0006_cleanup_and_rights.sql'), ('0007_members_only.sql'), ('0008_delete_person_attendee_rows.sql'), ('0009_database_boundaries.sql'), ('0010_role_write_rules.sql'), ('0011_family_links.sql'), ('0012_gate_guardian.sql'), ('0013_sensitive_encryption.sql'), ('0014_access_log.sql'), ('0015_member_safeguards.sql'), ('0016_definer_search_path.sql')`,
    );
    await migrate(pool);

    org = await one(`INSERT INTO orgs (name, slug) VALUES ('Keys camp', $1) RETURNING id`, [`keys-${tag}`]);
    owner = await one(`INSERT INTO users (email, name) VALUES ($1, 'Owner') RETURNING id`, [
      `owner-${tag}@example.test`,
    ]);
    invitee = await one(`INSERT INTO users (email, name) VALUES ($1, 'Tess') RETURNING id`, [email]);
    await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner')`, [org, owner]);
    person = await one(
      `INSERT INTO people (org_id, given_name, family_name, email, date_of_birth, phone)
       VALUES ($1, 'Tess', 'Teacher', $2, '1985-06-15', '+1 555 0100') RETURNING id`,
      [org, email],
    );
    await pool.query(`INSERT INTO person_roles (org_id, person_id, role) VALUES ($1, $2, 'instructor')`, [org, person]);

    const session = await one(
      `INSERT INTO sessions (org_id, name, starts_on, ends_on) VALUES ($1, 'Week 1', '2027-04-05', '2027-04-09') RETURNING id`,
      [org],
    );
    const cls = await one(
      `INSERT INTO classes (org_id, session_id, name, age_min, age_max, capacity, location, weekdays, series_starts_at, series_ends_at)
       VALUES ($1, $2, 'Art', 5, 15, 20, 'Studio', ARRAY[1]::smallint[], '2027-04-05T09:00:00Z', '2027-04-05T12:00:00Z') RETURNING id`,
      [org, session],
    );
    const meeting = await one(
      `INSERT INTO class_meetings (org_id, session_id, class_id, name, age_min, age_max, capacity, location, starts_at, ends_at)
       VALUES ($1, $2, $3, 'Art', 5, 15, 20, 'Studio', '2027-04-05T09:00:00Z', '2027-04-05T12:00:00Z') RETURNING id`,
      [org, session, cls],
    );
    await pool.query(`INSERT INTO session_instructors (org_id, class_meeting_id, person_id) VALUES ($1, $2, $3)`, [
      org,
      meeting,
      person,
    ]);

    const form = await one(
      `INSERT INTO registration_forms (org_id, name, draft_name) VALUES ($1, 'Form', 'Form') RETURNING id`,
      [org],
    );
    await pool.query(
      `INSERT INTO registration_form_versions (org_id, form_id, version, fields) VALUES ($1, $2, 1, '[]'::jsonb)`,
      [org, form],
    );
    const registration = await one(
      `INSERT INTO registrations (org_id, form_id, form_version, answers) VALUES ($1, $2, 1, '{}'::jsonb) RETURNING id`,
      [org, form],
    );
    await pool.query(`INSERT INTO registration_sessions (org_id, registration_id, session_id) VALUES ($1, $2, $3)`, [
      org,
      registration,
      session,
    ]);

    board = await one(`INSERT INTO boards (org_id, name, created_by) VALUES ($1, 'Board', $2) RETURNING id`, [
      org,
      owner,
    ]);
    await pool.query(
      `INSERT INTO project_members (org_id, board_id, person_id, role, access) VALUES ($1, $2, $3, 'creator', 'edit')`,
      [org, board, owner],
    );
    await pool.query(
      `INSERT INTO member_invites (org_id, email, name, role, token_hash) VALUES ($1, $2, 'Tess', 'viewer', $3)`,
      [org, email, hash(memberToken)],
    );
    await pool.query(
      `INSERT INTO project_invites (org_id, board_id, person_id, email, token_hash, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [org, board, person, email, hash(projectToken), owner],
    );

    before = await rows();
    await pool.query('DELETE FROM schema_migrations WHERE name = $1', [MIGRATION]);
    applied = await migrate(pool);
  });

  afterAll(async () => {
    await pool?.end().catch(() => {});
    await root?.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`).catch(() => {});
    await root?.end().catch(() => {});
  });

  it('applies over the data and keeps every row', async () => {
    expect(applied).toEqual([MIGRATION]);
    expect(await rows()).toEqual(before);
  });

  it('keys the four tables with org_id first', async () => {
    const { rows: keys } = await pool.query<{ table: string; key: string }>(
      `SELECT c.conrelid::regclass::text AS "table", pg_get_constraintdef(c.oid) AS key
         FROM pg_constraint c
        WHERE c.contype = 'p'
          AND c.conrelid::regclass::text IN ('person_roles', 'session_instructors', 'project_members', 'registration_sessions')
        ORDER BY 1`,
    );
    expect(keys).toEqual([
      { table: 'person_roles', key: 'PRIMARY KEY (org_id, person_id, role)' },
      { table: 'project_members', key: 'PRIMARY KEY (org_id, board_id, person_id)' },
      { table: 'registration_sessions', key: 'PRIMARY KEY (org_id, registration_id, session_id)' },
      { table: 'session_instructors', key: 'PRIMARY KEY (org_id, class_meeting_id, person_id)' },
    ]);
  });

  it('accepting a teacher invite still works when the person already holds the instructor role', async () => {
    await withOrg(pool, invitee, null, db => db.query('SELECT * FROM buxa_accept_invite($1)', [hash(memberToken)]));
    const roles = await pool.query('SELECT role FROM person_roles WHERE person_id = $1', [person]);
    expect(roles.rows).toEqual([{ role: 'instructor' }]);
  });

  it('accepting a project invite still works when the login is already on the board', async () => {
    await pool.query(`INSERT INTO project_members (org_id, board_id, person_id, role) VALUES ($1, $2, $3, 'member')`, [
      org,
      board,
      invitee,
    ]);
    await withOrg(pool, invitee, null, db =>
      db.query('SELECT * FROM buxa_accept_project_invite($1)', [hash(projectToken)]),
    );
    const members = await pool.query('SELECT 1 FROM project_members WHERE board_id = $1 AND person_id = $2', [
      board,
      invitee,
    ]);
    expect(members.rowCount).toBe(1);
  });
});
