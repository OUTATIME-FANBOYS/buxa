import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '../src';

const url = process.env.DATABASE_URL;

// Needs a real Postgres: DATABASE_URL (CI provides one). Migration 0010 (#604): staff neither invite people nor change the
// person roles of someone who can sign in.
describe.skipIf(!url)('staff rights (migration 0010)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(4).toString('hex');
  let org = '';
  let admin = '';
  let staff = '';
  let viewer = '';
  let linked = '';
  let family = '';
  let unlinked = '';

  const id = async (sql: string, values: unknown[]) =>
    (await pool.query<{ id: string }>(`${sql} RETURNING id`, values)).rows[0].id;
  const addRole = (actorId: string, person: string, role: string) =>
    withOrg(pool, actorId, org, db =>
      db.query('INSERT INTO person_roles (org_id, person_id, role) VALUES ($1, $2, $3)', [org, person, role]),
    );
  const dropRole = (actorId: string, person: string, role: string) =>
    withOrg(pool, actorId, org, db =>
      db.query('DELETE FROM person_roles WHERE person_id = $1 AND role = $2', [person, role]),
    );
  const invite = (actorId: string) =>
    withOrg(pool, actorId, org, db =>
      db.query(
        `INSERT INTO member_invites (org_id, email, name, role, token_hash, created_by, phone, date_of_birth)
         VALUES ($1, $2, 'Ann Lee', 'viewer', $3, $4, '+1 555 0100', '1985-06-15')`,
        [org, `ann-${tag}@rights.test`, createHash('sha256').update(randomBytes(32)).digest(), actorId],
      ),
    );

  beforeAll(async () => {
    await migrate(pool);
    org = await id(`INSERT INTO orgs(name, slug) VALUES ('Rights Camp', $1)`, [`rights-${tag}`]);
    const user = (label: string) =>
      id(`INSERT INTO users(email, name, first_name) VALUES ($1, 'Test', 'Test')`, [`${label}-${tag}@rights.test`]);
    admin = await user('admin');
    staff = await user('staff');
    viewer = await user('viewer');
    await pool.query(
      `INSERT INTO org_members(org_id, user_id, role) VALUES ($1,$2,'admin'), ($1,$3,'staff'), ($1,$4,'viewer')`,
      [org, admin, staff, viewer],
    );
    const person = (name: string, userId: string | null) =>
      id(
        `INSERT INTO people(org_id, given_name, family_name, phone, date_of_birth, user_id)
         VALUES ($1, $2, 'Test', '555-0100-000', '1990-01-01', $3)`,
        [org, name, userId],
      );
    linked = await person('Linked', viewer);
    family = await person('Family', null);
    unlinked = await person('Unlinked', null);
    await pool.query('INSERT INTO guardian_logins (org_id, user_id, person_id) VALUES ($1, $2, $3)', [
      org,
      await user('family'),
      family,
    ]);
    await pool.query(
      `INSERT INTO person_roles (org_id, person_id, role) VALUES ($1,$2,'instructor'), ($1,$3,'guardian')`,
      [org, linked, family],
    );
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = $1', [org]).catch(() => {});
    await pool.query('DELETE FROM users WHERE email LIKE $1', [`%-${tag}@rights.test`]).catch(() => {});
    await pool.end();
  });

  it('refuses staff and viewers a role change on a camp login or a family login', async () => {
    // A viewer may delete no role at all (migration 0010), so its delete matches no row.
    await expect(dropRole(viewer, linked, 'instructor')).resolves.toMatchObject({ rowCount: 0 });
    await expect(dropRole(staff, linked, 'instructor')).rejects.toMatchObject({ constraint: 'person_roles_login' });
    for (const actorId of [staff, viewer]) {
      await expect(addRole(actorId, linked, 'participant')).rejects.toMatchObject({ constraint: 'person_roles_login' });
    }
    await expect(dropRole(staff, family, 'guardian')).rejects.toMatchObject({ constraint: 'person_roles_login' });
  });

  it('lets staff change the roles of someone with no login, and an admin change anyone', async () => {
    await addRole(staff, unlinked, 'participant');
    await dropRole(staff, unlinked, 'participant');
    await addRole(admin, linked, 'participant');
    await dropRole(admin, linked, 'participant');
  });

  it('refuses a staff invite and allows an admin one', async () => {
    await expect(invite(staff)).rejects.toThrow(/row-level security/);
    await expect(invite(admin)).resolves.toBeDefined();
    const seen = await withOrg(pool, staff, org, db => db.query('SELECT 1 FROM member_invites'));
    expect(seen.rowCount).toBe(0);
  });
});
