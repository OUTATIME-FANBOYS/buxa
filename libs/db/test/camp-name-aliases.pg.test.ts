import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../src';

const url = process.env.DATABASE_URL;

// Migration 0018 adds the camp names as read-only views and a function over the old tables. These checks pin that: the views
// show the same rows, they run as the caller (so row-level security still applies), and the function reads the same camp.
describe.skipIf(!url)('camp name aliases (migration 0018)', () => {
  const pool = new pg.Pool({ connectionString: url });

  beforeAll(async () => {
    await migrate(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('camps and camp_members show the same rows as orgs and org_members', async () => {
    // One statement, so the counts are taken from the same snapshot; other suites write to this database at the same time.
    const { rows } = await pool.query<{ orgs: string; camps: string; members: string; camp_members: string }>(`
      SELECT (SELECT count(*) FROM orgs)::text AS orgs,
             (SELECT count(*) FROM camps)::text AS camps,
             (SELECT count(*) FROM org_members)::text AS members,
             (SELECT count(*) FROM camp_members)::text AS camp_members`);
    expect(rows[0].camps).toBe(rows[0].orgs);
    expect(rows[0].camp_members).toBe(rows[0].members);
  });

  it('both views run as the caller, so row-level security on the base tables still applies', async () => {
    const { rows } = await pool.query<{ reloptions: string[] | null }>(
      `SELECT reloptions FROM pg_class WHERE relname IN ('camps', 'camp_members') AND relkind = 'v'`,
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.reloptions).toContain('security_invoker=true');
    }
  });

  it('current_camp() reads the same camp as current_org()', async () => {
    const { rows } = await pool.query<{ same: boolean }>(
      'SELECT public.current_camp() IS NOT DISTINCT FROM public.current_org() AS same',
    );
    expect(rows[0].same).toBe(true);
  });
});
