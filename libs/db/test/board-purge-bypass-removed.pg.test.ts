import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '../src';

const url = process.env.DATABASE_URL;

// Migration 0008 removed the purge that ran as the owner and deleted across every camp (0005). These tests read the catalogue and
// fail if it comes back, or if a SECURITY DEFINER function in public deletes staff board rows (a definer bypasses row-level
// security). Other owner functions delete with their own camp and role checks, and are not in scope here.
describe.skipIf(!url)('board purge has no bypass (migration 0008)', () => {
  const pool = new pg.Pool({ connectionString: url });

  beforeAll(async () => {
    await migrate(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('the owner-level purge_deleted_board_rows function no longer exists, in any schema', async () => {
    const { rows } = await pool.query<{ name: string }>(
      `SELECT p.proname AS name FROM pg_proc p WHERE p.proname = 'purge_deleted_board_rows'`,
    );

    expect(rows).toEqual([]);
  });

  it('no SECURITY DEFINER function in public deletes staff board rows, so none can delete them across camps', async () => {
    const { rows } = await pool.query<{ name: string }>(
      `SELECT p.proname AS name
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prosecdef
          AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
          AND p.prosrc ~* 'delete\\s+from\\s+(public\\.)?(boards|project_columns|tasks|subtasks|task_comments|project_activity)\\M'
        ORDER BY p.proname`,
    );

    expect(rows.map(r => r.name)).toEqual([]);
  });

  it('the purge helpers are granted to the request role only, not to PUBLIC', async () => {
    const { rows } = await pool.query<{ name: string; public_exec: boolean; app_exec: boolean }>(
      `SELECT p.proname AS name,
              EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
                       WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS public_exec,
              has_function_privilege('buxa_app', p.oid, 'EXECUTE') AS app_exec
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN ('buxa_orgs_with_purgeable_project_rows', 'buxa_scrub_purged_project_activity')
        ORDER BY p.proname`,
    );

    expect(rows.map(r => r.name)).toEqual([
      'buxa_orgs_with_purgeable_project_rows',
      'buxa_scrub_purged_project_activity',
    ]);
    for (const row of rows) {
      expect(row.public_exec, `${row.name} is executable by PUBLIC`).toBe(false);
      expect(row.app_exec, `${row.name} is not executable by buxa_app`).toBe(true);
    }
  });
});
