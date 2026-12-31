import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { migrate, withOrg } from '../src';

// Removing a member (migration 0005): access goes, the person record and history stay, and an invite can bring them back.
const url = process.env.DATABASE_URL;

describe.skipIf(!url)('member removal (migration 0005)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(4).toString('hex');
  let org = '';
  let owner = '';
  let admin = '';
  let staff = '';
  let person = '';
  let board = '';
  let openTask = '';
  let doneTask = '';

  const id = async (sql: string, values: unknown[]) =>
    (await pool.query<{ id: string }>(`${sql} RETURNING id`, values)).rows[0].id;
  const remove = (actorId: string, memberId: string) =>
    withOrg(pool, actorId, org, db => db.query('SELECT buxa_remove_member($1, $2)', [org, memberId]));
  const assigneeOf = async (taskId: string) =>
    (await pool.query<{ assignee_id: string | null }>('SELECT assignee_id FROM tasks WHERE id = $1', [taskId])).rows[0]
      .assignee_id;

  beforeAll(async () => {
    await migrate(pool);
    org = await id(`INSERT INTO orgs(name, slug) VALUES ('Removal Camp', $1)`, [`removal-camp-${tag}`]);
    const user = (label: string) =>
      id(`INSERT INTO users(email, name, first_name) VALUES ($1, 'Test', 'Test')`, [`${label}-${tag}@removal.test`]);
    owner = await user('owner');
    admin = await user('admin');
    staff = await user('staff');
    await pool.query(
      `INSERT INTO org_members(org_id, user_id, role) VALUES ($1,$2,'owner'), ($1,$3,'admin'), ($1,$4,'staff')`,
      [org, owner, admin, staff],
    );
    person = await id(
      `INSERT INTO people(org_id, given_name, family_name, phone, date_of_birth, user_id)
       VALUES ($1, 'Test', 'Staff', '555-0100-000', '1990-01-01', $2)`,
      [org, staff],
    );
    board = await id(`INSERT INTO projects(org_id, name) VALUES ($1, 'Board')`, [org]);
    const column = await id(
      `INSERT INTO project_columns(org_id, project_id, name, kind, position) VALUES ($1, $2, 'To do', 'open', 1)`,
      [org, board],
    );
    const task = (title: string, done: boolean) =>
      id(
        `INSERT INTO tasks(org_id, project_id, column_id, title, position, assignee_id, completed_at)
         VALUES ($1, $2, $3, $4, 1, $5, CASE WHEN $6 THEN now() END)`,
        [org, board, column, title, staff, done],
      );
    openTask = await task('Open', false);
    doneTask = await task('Done', true);
    await pool.query(`INSERT INTO project_members(org_id, project_id, person_id, role) VALUES ($1, $2, $3, 'member')`, [
      org,
      board,
      staff,
    ]);
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = $1', [org]).catch(() => {});
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [[owner, admin, staff]]).catch(() => {});
    await pool.end();
  });

  it('refuses staff, yourself, and an admin removing the owner', async () => {
    await expect(remove(staff, admin)).rejects.toThrow('Only an admin or the owner');
    await expect(remove(owner, owner)).rejects.toThrow('You cannot remove yourself');
    await expect(remove(admin, owner)).rejects.toThrow('below your own access');
  });

  it('refuses removing an owner when the other owner has an end date', async () => {
    await pool.query(
      `UPDATE org_members SET role = 'owner', expires_at = '2099-01-01' WHERE org_id = $1 AND user_id = $2`,
      [org, admin],
    );
    await expect(remove(admin, owner)).rejects.toMatchObject({ code: '22023' });
    await pool.query(`UPDATE org_members SET role = 'admin', expires_at = NULL WHERE org_id = $1 AND user_id = $2`, [
      org,
      admin,
    ]);
  });

  it('revokes access, keeps the person and finished work, and audits it', async () => {
    await remove(admin, staff);

    const seen = await withOrg(pool, staff, org, async db => {
      const { rows } = await db.query<{ role: string | null }>('SELECT is_member($1) AS role', [org]);
      const ended = await db.query<{ org_name: string }>('SELECT org_name FROM buxa_ended_memberships_of()');

      return { role: rows[0].role, ended: ended.rows.map(r => r.org_name) };
    });
    expect(seen).toEqual({ role: null, ended: ['Removal Camp'] });
    expect((await pool.query('SELECT 1 FROM project_members WHERE org_id = $1', [org])).rowCount).toBe(0);
    expect(await assigneeOf(openTask)).toBeNull();
    expect(await assigneeOf(doneTask)).toBe(staff);
    expect((await pool.query('SELECT user_id FROM people WHERE id = $1', [person])).rows[0]).toEqual({
      user_id: staff,
    });
    const audit = await pool.query(`SELECT actor_id, entity_id FROM audit_log WHERE org_id = $1 AND action = $2`, [
      org,
      'member.remove',
    ]);
    expect(audit.rows).toEqual([{ actor_id: admin, entity_id: staff }]);
  });

  it('cannot be undone by clearing the end date, adding them to a project, or removing twice', async () => {
    await expect(
      withOrg(pool, owner, org, db => db.query('SELECT buxa_set_member_expiry($1, $2, NULL)', [org, staff])),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      pool.query(`INSERT INTO project_members(org_id, project_id, person_id, role) VALUES ($1, $2, $3, 'member')`, [
        org,
        board,
        staff,
      ]),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(remove(owner, staff)).rejects.toMatchObject({ code: 'P0002' });
  });

  it('a new invite brings them back on the same person record', async () => {
    const hash = randomBytes(32);
    await pool.query(
      `INSERT INTO member_invites(org_id, email, role, name, token_hash, created_by, expires_at)
       VALUES ($1, $2, 'viewer', 'Test Staff', $3, $4, now() + interval '1 day')`,
      [org, `staff-${tag}@removal.test`, hash, owner],
    );
    await withOrg(pool, staff, null, db => db.query('SELECT * FROM buxa_accept_invite($1)', [hash]));

    const member = await pool.query(
      'SELECT role, removed_at, expires_at FROM org_members WHERE org_id = $1 AND user_id = $2',
      [org, staff],
    );
    expect(member.rows).toEqual([{ role: 'viewer', removed_at: null, expires_at: null }]);
    expect((await pool.query('SELECT id FROM people WHERE org_id = $1', [org])).rows).toEqual([{ id: person }]);
  });
});
