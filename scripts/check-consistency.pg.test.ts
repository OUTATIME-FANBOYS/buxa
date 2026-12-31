import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '@buxa/db';
import { memberOf } from '../libs/db/test/support';
import { checkConsistency } from './check-consistency';

// Runs in a database of its own, so it can expect a clean result first and switch off triggers to make bad states.

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('consistency check', () => {
  const name = `check_${randomBytes(6).toString('hex')}`;
  let root: pg.Pool;
  let pool: pg.Pool;

  const one = async (sql: string, params: unknown[] = []): Promise<string> =>
    (await pool.query<{ id: string }>(sql, params)).rows[0].id;

  beforeAll(async () => {
    root = new pg.Pool({ connectionString: url });
    // Dropping the database at the end closes any connection still idle; that is not a failure.
    root.on('error', () => {});
    await root.query(`CREATE DATABASE "${name}"`);
    const own = new URL(url ?? '');
    own.pathname = `/${name}`;
    pool = new pg.Pool({ connectionString: own.toString() });
    pool.on('error', () => {});
    await migrate(pool);
  }, 60_000);

  afterAll(async () => {
    await pool.end();
    await root.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await root.end();
  });

  it('reports retention jobs that are not scheduled on a hosted database', async () => {
    const [finding] = await checkConsistency(pool, { requireJobs: true });
    expect(finding).toMatchObject({ name: 'retention_job_missing', level: 'problem', count: 2 });
  });

  it('finds nothing in an empty database, then each bad state by id, and changes nothing', async () => {
    expect(await checkConsistency(pool)).toEqual([]);

    const camp = await one(`INSERT INTO orgs (name, slug, timezone) VALUES ('Camp', 'check-camp', 'UTC') RETURNING id`);
    const ownerless = await one(`INSERT INTO orgs (name, slug) VALUES ('Empty', 'check-empty') RETURNING id`);
    await memberOf(pool, camp);
    const session = await one(
      `INSERT INTO sessions (org_id, name, starts_on, ends_on) VALUES ($1, 'S', current_date, current_date) RETURNING id`,
      [camp],
    );
    const day = await one(
      `INSERT INTO class_days (org_id, session_id, starts_at, ends_at, location, capacity)
       VALUES ($1, $2, now(), now() + interval '1 hour', 'Hall', 5) RETURNING id`,
      [camp, session],
    );
    const classId = await one('SELECT class_id AS id FROM class_days WHERE id = $1', [day]);
    const household = await one(`INSERT INTO households (org_id, name) VALUES ($1, 'H') RETURNING id`, [camp]);
    const person = async (role: string): Promise<string> => {
      const id = await one(
        `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone) VALUES ($1, 'Given', 'Family', '2016-01-01', '+1 555 0100') RETURNING id`,
        [camp],
      );
      await pool.query('INSERT INTO person_roles (org_id, person_id, role) VALUES ($1, $2, $3)', [camp, id, role]);

      return id;
    };
    const first = await person('camper');
    const second = await person('camper');
    for (const id of [first, second]) {
      await pool.query(
        `INSERT INTO enrolments (org_id, class_day_id, person_id, status) VALUES ($1, $2, $3, 'enrolled')`,
        [camp, day, id],
      );
    }
    const hold = await one(
      `INSERT INTO seat_holds (org_id, class_day_id, household_id, person_id, expires_at)
       VALUES ($1, $2, $3, $4, now() + interval '1 hour') RETURNING id`,
      [camp, day, household, first],
    );
    await pool.query('ALTER TABLE classes DISABLE TRIGGER USER');
    await pool.query('UPDATE classes SET capacity = 1 WHERE id = $1', [classId]);
    await pool.query('ALTER TABLE classes ENABLE TRIGGER USER');
    const group = await one(
      `INSERT INTO groups (org_id, session_id, name, capacity) VALUES ($1, $2, 'G', 1) RETURNING id`,
      [camp, session],
    );
    const room = await one(
      `INSERT INTO rooms (org_id, session_id, name, location, capacity) VALUES ($1, $2, 'R', 'Hall', 1) RETURNING id`,
      [camp, session],
    );
    for (const id of [first, second]) {
      await pool.query(
        `INSERT INTO assignments (org_id, session_id, person_id, role, group_id, room_id) VALUES ($1, $2, $3, 'camper', $4, $5)`,
        [camp, session, id, group, room],
      );
    }
    const visit = async (personId: string): Promise<string> =>
      one(
        `INSERT INTO check_ins (org_id, person_id, checked_in_at, method) VALUES ($1, $2, now() - interval '3 days', 'manual') RETURNING id`,
        [camp, personId],
      );
    const camperVisit = await visit(first);
    const staffVisit = await visit(await person('instructor'));
    const oldCode = await one(
      `INSERT INTO gate_verification_codes (org_id, household_id, purpose, code_hash, created_at, expires_at)
       VALUES ($1, $2, 'gate', $3, now() - interval '60 days', now() - interval '59 days') RETURNING id`,
      [camp, household, randomBytes(32)],
    );
    const counts = async () =>
      (
        await pool.query(
          `SELECT (SELECT count(*) FROM seat_holds) AS holds, (SELECT count(*) FROM gate_verification_codes) AS codes,
                  (SELECT count(*) FROM check_ins WHERE checked_out_at IS NULL) AS open`,
        )
      ).rows[0] as unknown;
    const before = await counts();

    const findings = await checkConsistency(pool);

    expect(Object.fromEntries(findings.map(f => [f.name, f.ids]))).toEqual({
      class_over_capacity: [classId],
      group_over_capacity: [group],
      room_over_capacity: [room],
      camper_not_checked_out: [camperVisit],
      other_visit_open: [staffVisit],
      hold_for_enrolled_child: [hold],
      camp_without_owner: [ownerless],
      cleanup_overdue: [oldCode],
    });
    expect(JSON.stringify(findings)).not.toMatch(/Given|Family/);
    expect(await counts()).toEqual(before);
  });

  it('refuses a login that row-level security applies to', async () => {
    const login = `check_login_${randomBytes(6).toString('hex')}`;
    await root.query(`CREATE ROLE ${login} LOGIN PASSWORD 'x'`);
    const own = new URL(url ?? '');
    own.pathname = `/${name}`;
    own.username = login;
    own.password = 'x';
    const restricted = new pg.Pool({ connectionString: own.toString() });
    try {
      await expect(checkConsistency(restricted)).rejects.toThrow(/row-level security/);
    } finally {
      await restricted.end();
      await root.query(`DROP ROLE ${login}`);
    }
  });
});
