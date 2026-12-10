import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '../src';

const url = process.env.DATABASE_URL;

// A class has no price (migration 0004 removed the price and early-bird columns and their checks). Prices belong to the session,
// and that comes later. These need a real Postgres (DATABASE_URL), migrated from scratch.
describe.skipIf(!url)('class prices are removed by migration 0004', () => {
  const pool = new pg.Pool({ connectionString: url });

  beforeAll(async () => {
    await migrate(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('after migrating, no price or early-bird column or check is left on the class, series or registration tables', async () => {
    const columns = await pool.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name IN ('class_meetings', 'classes', 'registration_classes')
          AND column_name ~ '(price|early_bird)'`,
    );
    expect(columns.rows).toEqual([]);

    // The session (classes) carries its own price since migration 0005, so only the class tables are checked here.
    const checks = await pool.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint
        WHERE connamespace = 'public'::regnamespace AND conname ~ '(price|early_bird)'
          AND conrelid IN ('class_meetings'::regclass, 'classes'::regclass, 'registration_classes'::regclass)`,
    );
    expect(checks.rows).toEqual([]);
  });
});
