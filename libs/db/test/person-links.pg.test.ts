import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { poolConfigFor } from '../src';

const url = process.env.DATABASE_URL;

/** Deleting a person must not fail on a link nobody thought about: every link removes or clears its row, or is listed here. */
describe.skipIf(!url)('every link to a person says what deleting them does', () => {
  let pool: pg.Pool;

  beforeAll(() => {
    pool = new pg.Pool(poolConfigFor(url ?? ''));
  });
  afterAll(async () => {
    await pool.end();
  });

  it('only a signed waiver refuses the delete', async () => {
    const { rows } = await pool.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint
        WHERE contype = 'f' AND confrelid = 'public.people'::regclass AND confdeltype IN ('a', 'r') ORDER BY conname`,
    );
    expect(rows.map(r => r.conname)).toEqual(['waiver_signatures_camper_fkey', 'waiver_signatures_signer_fkey']);
  });
});
