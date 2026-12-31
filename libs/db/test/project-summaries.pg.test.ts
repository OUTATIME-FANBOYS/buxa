import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';

/*
 * Project summaries (migration 0026): row-level security. A stored summary is visible to exactly the people who can see the project,
 * in its camp, and to nobody else. The app role writes it once and cannot change or remove it. These run as the app role through
 * withOrg, so the policies themselves are what is tested. The repository's own checks (visibility, the audit row and the narrow
 * input) are in layers/server/src/projectSummary/PgProjectSummaryRepository.pg.test.ts.
 */

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('project summaries: visibility and camp isolation (migration 0026)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(6).toString('hex');

  let campA = '';
  let campB = '';
  let ownerA = '';
  let adminA = '';
  let editor = '';
  let viewer = '';
  let outsider = '';
  let ownerB = '';
  let boardId = '';
  let summaryId = '';

  beforeAll(async () => {
    await migrate(pool);

    const orgs = await pool.query<{ id: string }>(
      `INSERT INTO orgs (name, slug, timezone) VALUES ('Summary A', $1, 'Australia/Sydney'), ('Summary B', $2, 'Australia/Sydney') RETURNING id`,
      [`summary-a-${tag}`, `summary-b-${tag}`],
    );
    [campA, campB] = orgs.rows.map(r => r.id);

    const users = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) SELECT 'summary-' || $1 || '-' || n || '@example.test', 'u' || n FROM generate_series(1, 6) n RETURNING id`,
      [tag],
    );
    [ownerA, adminA, editor, viewer, outsider, ownerB] = users.rows.map(r => r.id);

    await pool.query(
      `INSERT INTO org_members (org_id, user_id, role) VALUES
         ($1, $2, 'owner'), ($1, $3, 'admin'), ($1, $4, 'staff'), ($1, $5, 'viewer'), ($1, $6, 'staff'),
         ($7, $8, 'owner')`,
      [campA, ownerA, adminA, editor, viewer, outsider, campB, ownerB],
    );

    // The owner creates the project. The editor (edit) and the viewer (view) are members. The outsider is camp staff, not a member.
    boardId = randomUUID();
    await withOrg(pool, ownerA, campA, async db => {
      await db.query(`INSERT INTO projects (id, org_id, name, created_by) VALUES ($1, $2, 'Summer registration', $3)`, [
        boardId,
        campA,
        ownerA,
      ]);
      await db.query(
        `INSERT INTO project_members (org_id, project_id, person_id, role, access) VALUES ($1, $2, $3, 'creator', 'edit')`,
        [campA, boardId, ownerA],
      );
    });
    await pool.query(
      `INSERT INTO project_members (org_id, project_id, person_id, role, access) VALUES ($1, $2, $3, 'member', 'edit'), ($1, $2, $4, 'member', 'view')`,
      [campA, boardId, editor, viewer],
    );

    // One stored summary, written by the editor (the person who asked for it).
    const created = await withOrg(pool, editor, campA, db =>
      db.query<{ id: string }>(
        `INSERT INTO project_summaries (org_id, project_id, agent_key, generated_by, body)
         VALUES ($1, $2, 'summary', $3, '{"sections": []}'::jsonb) RETURNING id`,
        [campA, boardId, editor],
      ),
    );
    summaryId = created.rows[0].id;
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = ANY($1::uuid[])', [[campA, campB]]);
    await pool.end();
  });

  const countVisible = (userId: string, orgId: string) =>
    withOrg(pool, userId, orgId, async db => {
      const { rows } = await db.query<{ n: string }>(
        'SELECT count(*)::text AS n FROM project_summaries WHERE project_id = $1',
        [boardId],
      );

      return Number(rows[0].n);
    });

  it('a project member with edit access can read the stored summary', async () => {
    expect(summaryId).not.toBe('');
    expect(await countVisible(editor, campA)).toBe(1);
  });

  it('a project member with view access can read it too', async () => {
    expect(await countVisible(viewer, campA)).toBe(1);
  });

  it('an admin of the camp sees it, as they see every project', async () => {
    expect(await countVisible(adminA, campA)).toBe(1);
  });

  it('the owner of the camp sees it too', async () => {
    expect(await countVisible(ownerA, campA)).toBe(1);
  });

  it('a camp staff member who is not a project member cannot read its summary', async () => {
    expect(await countVisible(outsider, campA)).toBe(0);
  });

  it('a person in another camp cannot read the summary, even with the project id', async () => {
    expect(await countVisible(ownerB, campB)).toBe(0);
  });

  it('a person in another camp cannot read it by its id', async () => {
    const rows = await withOrg(pool, ownerB, campB, db =>
      db.query('SELECT id FROM project_summaries WHERE id = $1', [summaryId]),
    );
    expect(rows.rows).toHaveLength(0);
  });

  it('a person who cannot see the project cannot write a summary for it', async () => {
    await expect(
      withOrg(pool, outsider, campA, db =>
        db.query(
          `INSERT INTO project_summaries (org_id, project_id, agent_key, generated_by, body) VALUES ($1, $2, 'summary', $3, '{}'::jsonb)`,
          [campA, boardId, outsider],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('a summary cannot name another person as the one who asked for it', async () => {
    await expect(
      withOrg(pool, editor, campA, db =>
        db.query(
          `INSERT INTO project_summaries (org_id, project_id, agent_key, generated_by, body) VALUES ($1, $2, 'summary', $3, '{}'::jsonb)`,
          [campA, boardId, ownerA],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('a summary is written once: the app role cannot change or remove it', async () => {
    await expect(
      withOrg(pool, ownerA, campA, db =>
        db.query(`UPDATE project_summaries SET agent_key = 'changed' WHERE id = $1`, [summaryId]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      withOrg(pool, ownerA, campA, db => db.query(`DELETE FROM project_summaries WHERE id = $1`, [summaryId])),
    ).rejects.toThrow(/permission denied/);
  });
});
