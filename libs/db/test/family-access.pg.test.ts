import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '../src';

// Migrations 0011 and 0012: who becomes a child's guardian, and what a guardian's login and phone reach. Needs DATABASE_URL.

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('family access rules', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  let camp = '';
  let owner = '';
  let admin = '';
  let staff = '';

  const one = async (sql: string, values: unknown[] = []) => (await pool.query<{ id: string }>(sql, values)).rows[0].id;
  const as = (userId: string, sql: string, values: unknown[] = []) =>
    withOrg(pool, userId, camp, db => db.query(sql, values));
  const user = (email = `${randomUUID()}@example.test`) =>
    one(`INSERT INTO users (email, name, first_name, last_name) VALUES ($1, 'Test', 'Test', 'User') RETURNING id`, [
      email,
    ]);
  const person = (born: string, email: string | null = null) =>
    one(
      `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone, email)
       VALUES ($1, 'P', 'Test', $2, '+1 555 0100', $3) RETURNING id`,
      [camp, born, email],
    );
  const child = () => person('2015-01-01');
  const adult = (email: string | null = null) => person('1985-01-01', email);
  const household = () => one(`INSERT INTO households (org_id, name) VALUES ($1, 'H') RETURNING id`, [camp]);
  const join = (userId: string | null, householdId: string, personId: string, guardian: boolean) => {
    const sql = `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian, can_pickup)
                 VALUES ($1, $2, $3, 'x', $4, $4)`;
    const values = [camp, householdId, personId, guardian];

    return userId ? as(userId, sql, values) : pool.query(sql, values);
  };
  /** A household with a guardian who has an email address, and one child. */
  const family = async () => {
    const id = await household();
    const email = `${randomUUID()}@example.test`;
    const guardian = await adult(email);
    const kid = await child();
    await join(null, id, guardian, true);
    await join(null, id, kid, false);

    return { id, guardian, kid, email };
  };
  /** A confirmed phone for one guardian. */
  const phone = async (householdId: string, guardian: string) => {
    const hash = randomBytes(32);
    await pool.query(
      `INSERT INTO device_tokens (org_id, household_id, guardian_person_id, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, now() + interval '1 day')`,
      [camp, householdId, guardian, hash],
    );

    return hash;
  };
  const live = async (hash: Buffer) =>
    (await pool.query('SELECT 1 FROM device_tokens WHERE token_hash = $1 AND revoked_at IS NULL', [hash])).rowCount;

  beforeAll(async () => {
    await migrate(pool);
    camp = await one(`INSERT INTO orgs (name, slug) VALUES ('Family access', $1) RETURNING id`, [`fa-${tag}`]);
    [owner, admin, staff] = [await user(), await user(), await user()];
    await pool.query(
      `INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'admin'), ($1, $4, 'staff')`,
      [camp, owner, admin, staff],
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  it('lets only an admin or the owner add a guardian, or a child to a household that has one', async () => {
    const mine = await family();

    await expect(join(staff, await household(), await adult(), true)).rejects.toThrow(/add a parent or guardian/);
    await expect(join(staff, mine.id, await child(), false)).rejects.toThrow(/add a child/);
    await expect(
      as(staff, 'UPDATE household_members SET is_guardian = true WHERE person_id = $1', [mine.kid]),
    ).rejects.toThrow(/add a parent or guardian/);
    await expect(join(admin, mine.id, await child(), false)).resolves.toBeDefined();
    // With no guardian to see them, a child is a staff matter.
    await expect(join(staff, await household(), await child(), false)).resolves.toBeDefined();
  });

  it('keeps the email of a child or a guardian, and every login link, out of staff hands', async () => {
    const mine = await family();
    const setEmail = (userId: string, id: string) =>
      as(userId, 'UPDATE people SET email = $2 WHERE id = $1', [id, `${randomUUID()}@example.test`]);

    await expect(setEmail(staff, mine.kid)).rejects.toThrow(/email of a child or a guardian/);
    await expect(setEmail(staff, mine.guardian)).rejects.toThrow(/email of a child or a guardian/);
    await expect(as(owner, 'UPDATE people SET user_id = $2 WHERE id = $1', [mine.guardian, staff])).rejects.toThrow(
      /accepting an invite/,
    );
    expect((await as(staff, `UPDATE people SET phone = '+1 555 0111' WHERE id = $1`, [mine.kid])).rowCount).toBe(1);
    expect((await setEmail(admin, mine.kid)).rowCount).toBe(1);
  });

  it('links a login to a child’s or a guardian’s record only when the addresses match', async () => {
    const mine = await family();
    const other = await user();

    // The owner connection with a signed-in user, as a function that runs with the owner's rights sees it.
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query(`SELECT set_config('app.user_id', $1, true)`, [other]);
      await expect(db.query('UPDATE people SET user_id = $2 WHERE id = $1', [mine.guardian, other])).rejects.toThrow(
        /cannot be used/,
      );
    } finally {
      await db.query('ROLLBACK');
      db.release();
    }
  });

  it('never links a child’s record when a member invite is accepted', async () => {
    const email = `${randomUUID()}@example.test`;
    const kid = await person('2015-01-01', email);
    const invitee = await user(email);
    const hash = randomBytes(32);
    await pool.query(
      `INSERT INTO member_invites (org_id, email, token_hash, expires_at, phone, date_of_birth, created_by, name, role)
       VALUES ($1, $2, $3, now() + interval '1 day', '+1 555 0100', '1985-01-01', $4, 'T', 'viewer')`,
      [camp, email, hash, owner],
    );

    await as(invitee, 'SELECT * FROM buxa_accept_invite($1)', [hash]);

    const rows = await pool.query<{ id: string; email: string | null }>(
      'SELECT id, email FROM people WHERE user_id = $1',
      [invitee],
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0].id).not.toBe(kid);
    expect(rows.rows[0].email).toBeNull();
  });

  it('shows a guardian’s phone their own children only, not another household’s of a shared child', async () => {
    const mine = await family();
    const theirs = await family();
    const grown = await adult();
    await join(null, mine.id, grown, false);
    await join(null, theirs.id, mine.kid, false);
    const session = await one(`INSERT INTO sessions (org_id, name) VALUES ($1, 'Today') RETURNING id`, [camp]);
    const day = await one(
      `INSERT INTO class_days (org_id, session_id, name, capacity, location, starts_at, ends_at)
       VALUES ($1, $2, 'Art', 20, 'Studio', now(), now() + interval '1 hour') RETURNING id`,
      [camp, session],
    );
    for (const id of [mine.kid, theirs.kid, grown]) {
      await pool.query(
        `INSERT INTO enrolments (org_id, class_day_id, person_id, status) VALUES ($1, $2, $3, 'enrolled')`,
        [camp, day, id],
      );
    }
    const hash = await phone(mine.id, mine.guardian);

    const { rows } = await withOrg(pool, null, null, db =>
      db.query<{ person_id: string }>('SELECT person_id FROM buxa_gate_children_v1($1)', [hash]),
    );

    expect(rows.map(r => r.person_id)).toEqual([mine.kid]);
  });

  it('ends a guardian’s confirmed phones when their access changes', async () => {
    const changes: ((f: { guardian: string }) => Promise<unknown>)[] = [
      f =>
        pool.query('UPDATE household_members SET is_guardian = false, can_pickup = false WHERE person_id = $1', [
          f.guardian,
        ]),
      f => pool.query('UPDATE household_members SET can_pickup = false WHERE person_id = $1', [f.guardian]),
      f => pool.query('DELETE FROM household_members WHERE person_id = $1', [f.guardian]),
      f => as(admin, 'UPDATE people SET email = $2 WHERE id = $1', [f.guardian, `${randomUUID()}@example.test`]),
      f => as(admin, 'UPDATE people SET archived_at = now() WHERE id = $1', [f.guardian]),
    ];
    for (const change of changes) {
      const mine = await family();
      const hash = await phone(mine.id, mine.guardian);
      expect(await live(hash)).toBe(1);
      await change(mine);
      expect(await live(hash)).toBe(0);
    }
  });

  it('ends every confirmed phone when the camp gets a new link, and audits it', async () => {
    const mine = await family();
    await pool.query(
      `INSERT INTO camp_gates (org_id, token_hash, token_ciphertext, token_iv, token_auth_tag) VALUES ($1, $2, $3, $4, $5)`,
      [camp, randomBytes(32), Buffer.alloc(8), Buffer.alloc(12), Buffer.alloc(16)],
    );
    const hash = await phone(mine.id, mine.guardian);

    await as(admin, 'UPDATE camp_gates SET token_hash = $2 WHERE org_id = $1', [camp, randomBytes(32)]);

    expect(await live(hash)).toBe(0);
    const audited = await pool.query(
      `SELECT 1 FROM audit_log WHERE org_id = $1 AND action = 'gate.device_revoke' AND data->>'reason' = 'access_changed'`,
      [camp],
    );
    expect(audited.rowCount).toBeGreaterThan(0);
  });

  it('still lets the owner delete a guardian who has a confirmed phone', async () => {
    const mine = await family();
    await phone(mine.id, mine.guardian);

    await expect(as(owner, 'SELECT buxa_delete_person($1, $2)', [camp, mine.guardian])).resolves.toBeDefined();
  });
});
