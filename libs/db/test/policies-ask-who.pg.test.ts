import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { poolConfigFor } from '../src';

const url = process.env.DATABASE_URL;

/**
 * A rule that only compares the camp id lets anyone who names the camp read it: a parent's login, an expired team member, an
 * outsider. Every rule that grants access has to ask who the person is.
 */
describe.skipIf(!url)('every access rule asks who the person is', () => {
  let pool: pg.Pool;

  // Rules that are meant to have no such question, and why.
  const EXCEPTIONS = [
    'gate_verification_codes.gate_verification_codes_deny', // refuses everyone
    'kiosk_codes.kiosk_codes_deny', // refuses everyone
    'rate_limits.rate_limits_function_only', // holds no camp data; reached only through its function
  ];
  // The names that mean a rule looks at the signed-in person, directly or through a helper.
  const ASKS_WHO =
    /is_member|current_user_id|app\.user_id|guardian|can_see|can_edit|can_manage|is_project|buxa_is|buxa_can|buxa_volunteer|role_in/;

  beforeAll(() => {
    pool = new pg.Pool(poolConfigFor(url ?? ''));
  });
  afterAll(async () => {
    await pool.end();
  });

  it('has no permissive rule that only checks the camp', async () => {
    const { rows } = await pool.query<{ name: string; rule: string }>(
      `SELECT tablename || '.' || policyname AS name, coalesce(qual, '') || ' ' || coalesce(with_check, '') AS rule
         FROM pg_policies WHERE schemaname = 'public' AND permissive = 'PERMISSIVE' ORDER BY 1`,
    );
    const open = rows.filter(r => !ASKS_WHO.test(r.rule) && !EXCEPTIONS.includes(r.name)).map(r => r.name);
    expect(open).toEqual([]);
  });
});
