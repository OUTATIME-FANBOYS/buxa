/**
 * How long the app's database work may wait, per tenant transaction (audit A-03). `withOrg` sets them for its own transaction
 * only (like SET LOCAL), so they hold through a session or a transaction pooler, need nothing from the host, and never reach
 * migrations, which use their own connection.
 */
export const APP_TIMEOUTS = {
  /** One statement. A bulk job runs many short statements, so it is not limited as a whole. */
  statement: '15s',
  /** Waiting for a row or table lock another transaction holds. */
  lock: '5s',
  /** An open transaction that sends nothing. Postgres then ends the connection, which frees its locks. */
  idleInTransaction: '30s',
} as const;

/** Safe to show to a person. It never names a table, a lock or a statement. */
export const DATABASE_BUSY_MESSAGE = 'The database was busy, so the request was stopped. Please try again.';

/** 57014 statement cancelled, 55P03 lock not available, 25P03 idle in transaction for too long. */
const TIMEOUT_CODES = new Set(['57014', '55P03', '25P03']);

/** True when the database stopped the work for taking too long, also when that error is the cause of another one. */
export function isDatabaseTimeout(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  if ('code' in error && TIMEOUT_CODES.has(String(error.code))) {
    return true;
  }

  return 'cause' in error && isDatabaseTimeout(error.cause);
}
