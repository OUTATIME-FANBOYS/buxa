import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate, isDatabaseTimeout, transaction, withOrg } from '../src';
import { memberOf } from './support';

// Audit A-03: the app's transactions give up on a stuck lock, and the settings end with the transaction.

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('database timeouts', () => {
  // One connection, so the query after a transaction runs on the connection that transaction used.
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  const holder = new pg.Pool({ connectionString: url, max: 1 });
  let camp: string;
  let user: string;

  const settings = `SELECT current_setting('statement_timeout') AS statement, current_setting('lock_timeout') AS lock,
                           current_setting('idle_in_transaction_session_timeout') AS idle`;

  beforeAll(async () => {
    await migrate(holder);
    camp = (
      await holder.query<{ id: string }>(`INSERT INTO orgs (name, slug) VALUES ('Slow', $1) RETURNING id`, [
        `slow-${randomBytes(6).toString('hex')}`,
      ])
    ).rows[0].id;
    user = await memberOf(holder, camp);
  });

  afterAll(async () => {
    await holder.query('DELETE FROM orgs WHERE id = $1', [camp]);
    await holder.query('DELETE FROM users WHERE id = $1', [user]);
    await pool.end();
    await holder.end();
  });

  it('sets them for a tenant transaction only', async () => {
    const before = (await pool.query(settings)).rows[0] as unknown;

    const inside = await withOrg(pool, user, camp, async db => (await db.query(settings)).rows[0] as unknown);

    expect(inside).toEqual({ statement: '15s', lock: '5s', idle: '30s' });
    expect((await pool.query(settings)).rows[0]).toEqual(before);
  });

  it('a request blocked on a lock fails fast with a timeout error', async () => {
    const blocker = await holder.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT 1 FROM orgs WHERE id = $1 FOR UPDATE', [camp]);
      const started = Date.now();

      const error: unknown = await withOrg(pool, user, camp, db =>
        db.query('UPDATE orgs SET name = name WHERE id = $1', [camp]),
      ).catch((e: unknown) => e);

      expect(error).toMatchObject({ code: '55P03' });
      expect(isDatabaseTimeout(error)).toBe(true);
      expect(Date.now() - started).toBeLessThan(10_000);
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
    }
  }, 20_000);

  it('a transaction left idle too long is ended, reported as a timeout, and the pool recovers', async () => {
    const error: unknown = await transaction(pool, async db => {
      await db.query(`SET LOCAL idle_in_transaction_session_timeout = '100ms'`);
      await new Promise(done => setTimeout(done, 500));
      await db.query('SELECT 1');
    }).catch((e: unknown) => e);

    expect(isDatabaseTimeout(error)).toBe(true);
    expect((await pool.query('SELECT 1 AS one')).rows[0]).toEqual({ one: 1 });
  });
});
