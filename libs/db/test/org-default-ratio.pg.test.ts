import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '@buxa/db';

/*
 * The camp's default staff ratio (migration 0025): empty by default, and bounded when set. Runs against the database in DATABASE_URL,
 * and is skipped without one.
 */

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('camp default staff ratio (migration 0025)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  let camp = '';

  beforeAll(async () => {
    await migrate(pool);
    camp = (
      await pool.query<{ id: string }>(`INSERT INTO orgs (name, slug) VALUES ('Ratio', $1) RETURNING id`, [
        `ratio-${tag}`,
      ])
    ).rows[0].id;
  });

  afterAll(async () => {
    await pool.end();
  });

  it('is empty for a camp that has not set one', async () => {
    const { rows } = await pool.query<{ default_ratio_campers: number | null }>(
      'SELECT default_ratio_campers FROM orgs WHERE id = $1',
      [camp],
    );

    expect(rows[0].default_ratio_campers).toBeNull();
  });

  it('accepts a ratio from 1 to 100 campers per staff member', async () => {
    await pool.query('UPDATE orgs SET default_ratio_campers = 5 WHERE id = $1', [camp]);
    await pool.query('UPDATE orgs SET default_ratio_campers = 100 WHERE id = $1', [camp]);
    const { rows } = await pool.query<{ default_ratio_campers: number }>(
      'SELECT default_ratio_campers FROM orgs WHERE id = $1',
      [camp],
    );

    expect(rows[0].default_ratio_campers).toBe(100);
  });

  it('refuses zero, a negative number, and more than 100', async () => {
    for (const bad of [0, -1, 101]) {
      await expect(pool.query('UPDATE orgs SET default_ratio_campers = $2 WHERE id = $1', [camp, bad])).rejects.toThrow(
        /orgs_default_ratio_campers_check/,
      );
    }
  });
});
