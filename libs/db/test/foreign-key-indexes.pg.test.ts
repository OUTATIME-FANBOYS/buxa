import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '../src';

const url = process.env.DATABASE_URL;

// Every foreign key in the public schema must have an index whose leading columns are the key's columns. Without one, deleting or
// updating the parent scans the child table and takes locks while it does (migration 0015 added the 54 that lacked one). This test
// fails the build when a new foreign key ships without its index.
describe.skipIf(!url)('foreign keys are indexed', () => {
  const pool = new pg.Pool({ connectionString: url });

  beforeAll(async () => {
    await migrate(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('has an index leading with the columns of every foreign key in the public schema', async () => {
    const { rows } = await pool.query<{ table_name: string; constraint_name: string }>(`
      SELECT c.conrelid::regclass::text AS table_name, c.conname AS constraint_name
      FROM pg_constraint c
      WHERE c.contype = 'f'
        AND c.connamespace = 'public'::regnamespace
        AND NOT EXISTS (
          SELECT 1 FROM pg_index i
          WHERE i.indrelid = c.conrelid
            AND (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] = c.conkey::int2[]
        )
      ORDER BY 1, 2`);

    expect(rows.map(r => `${r.table_name}.${r.constraint_name}`)).toEqual([]);
  });
});
