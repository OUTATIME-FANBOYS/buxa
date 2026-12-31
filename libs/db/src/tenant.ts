import { AsyncLocalStorage } from 'node:async_hooks';
import type { Pool, PoolClient } from 'pg';
import { isUuid } from '@buxa/domain';
import { errorMessage } from './errors';
import { assertRestrictedLogin } from './connection';
import { APP_TIMEOUTS, isDatabaseTimeout } from './timeouts';

/**
 * Runs `work` in one transaction: committed if it returns, rolled back if it throws.
 * If the rollback itself fails, the connection may still be inside a transaction with the role switched, so it is
 * destroyed (released with an error) instead of returning to the pool, and the rollback failure is thrown with the
 * original error as its cause. A connection the server ends while the work is between statements (the idle-in-transaction
 * timeout) is destroyed the same way, and the server's own error is thrown.
 */
export async function transaction<T>(pool: Pool, work: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  // The pool does not listen to a client it has lent out, so without this a connection the server ends would crash the process.
  let lost: Error | undefined;
  const onError = (error: Error): void => {
    lost ??= error;
  };
  db.on('error', onError);
  let result: T;
  try {
    await db.query('BEGIN');
    result = await work(db);
    await db.query('COMMIT');
  } catch (error) {
    try {
      await db.query('ROLLBACK');
    } catch (rollbackError) {
      // A destroyed connection keeps the listener: it may still report errors while it closes.
      db.release(rollbackError instanceof Error ? rollbackError : new Error(String(rollbackError)));
      if (lost && isDatabaseTimeout(lost)) {
        throw lost;
      }
      throw new Error(`Rollback failed and the database connection was discarded: ${errorMessage(rollbackError)}`, {
        cause: error,
      });
    }
    db.removeListener('error', onError);
    db.release();
    throw error;
  }
  db.removeListener('error', onError);
  db.release();

  return result;
}

interface Ambient {
  pool: Pool;
  userId: string;
  orgId: string;
  db: PoolClient;
  /** A nested call failed. The transaction must not be committed, even if the caller handled the error. */
  failed: boolean;
  open: boolean;
}

const ambient = new AsyncLocalStorage<Ambient>();

/**
 * Runs `work` as one tenant transaction: every `withOrg` call inside it, for the same pool, person and camp, joins it instead of
 * opening its own. So several service calls that each commit on their own here commit together or not at all. Run them one after
 * another, not in parallel: they share one connection.
 */
export async function withOneTransaction<T>(
  pool: Pool,
  userId: string,
  orgId: string,
  work: () => Promise<T>,
): Promise<T> {
  return withOrg(pool, userId, orgId, async db => {
    const joined: Ambient = { pool, userId, orgId, db, failed: false, open: true };
    try {
      const result = await ambient.run(joined, work);
      if (joined.failed) {
        // Postgres would turn a COMMIT of a failed transaction into a silent rollback, so say so.
        throw new Error('A step failed, so nothing was saved.');
      }

      return result;
    } finally {
      joined.open = false;
    }
  });
}

/**
 * The only way request code touches tenant data: a transaction run as the restricted `buxa_app` role with the signed-in
 * user and the organisation fixed, so row-level security decides what is visible. The user must be a member of the
 * organisation (migration 0032, is_member), so a user with no membership sees nothing even when the organisation is right.
 * With no user or no org (null) every tenant table reads as empty.
 */
export async function withOrg<T>(
  pool: Pool,
  userId: string | null,
  orgId: string | null,
  work: (db: PoolClient) => Promise<T>,
): Promise<T> {
  if (userId !== null && !isUuid(userId)) {
    throw new Error('Invalid user id');
  }
  if (orgId !== null && !isUuid(orgId)) {
    throw new Error('Invalid organisation id');
  }
  const joined = ambient.getStore();
  if (joined?.open && joined.pool === pool) {
    if (joined.userId !== userId || joined.orgId !== orgId) {
      throw new Error('A joined transaction belongs to one person and one camp.');
    }
    try {
      return await work(joined.db);
    } catch (error) {
      joined.failed = true;
      throw error;
    }
  }
  // In production, tenant data is served only through a login that row-level security applies to. The check is
  // memoised per pool, so it costs one query per instance. Tests and local runs skip it.
  if (process.env.NODE_ENV === 'production') {
    await assertRestrictedLogin(pool);
  }

  return transaction(pool, async db => {
    // One round trip for all of them. set_config(…, true) is SET LOCAL: each setting ends with the transaction.
    await db.query(
      `SELECT set_config('role', 'buxa_app', true), set_config('app.user_id', $1, true), set_config('app.org_id', $2, true),
              set_config('statement_timeout', $3, true), set_config('lock_timeout', $4, true),
              set_config('idle_in_transaction_session_timeout', $5, true)`,
      [userId ?? '', orgId ?? '', APP_TIMEOUTS.statement, APP_TIMEOUTS.lock, APP_TIMEOUTS.idleInTransaction],
    );

    return work(db);
  });
}
