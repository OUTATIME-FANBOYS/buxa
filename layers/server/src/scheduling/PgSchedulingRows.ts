import { RuleSchema, type Booking, type Resource, type RuleRecord } from '@buxa/contracts';
import type { Db } from '../people/pgRows';
import { PersonNotFoundError, PoolNotFoundError, RuleNotFoundError } from './errors';

/*
 * Row shapes and reads for pools, bookings, rules and the person locks. Every query runs inside withOrg (row-level security), so
 * another camp's rows are invisible here. Reads never write.
 */

interface PoolRow {
  id: string;
  name: string;
  units: number;
  notes: string | null;
}

interface BookingRow {
  id: string;
  pool_id: string;
  quantity: number;
  starts_at: Date;
  ends_at: Date;
  person_id: string | null;
  reason: string | null;
}

interface RuleRow {
  id: string;
  kind: string;
  params: Record<string, unknown>;
}

export const toPool = (row: PoolRow): Resource => ({
  id: row.id,
  name: row.name,
  units: row.units,
  ...(row.notes !== null ? { notes: row.notes } : {}),
});

export const toBooking = (row: BookingRow): Booking => ({
  id: row.id,
  poolId: row.pool_id,
  quantity: row.quantity,
  startsAt: row.starts_at.toISOString(),
  endsAt: row.ends_at.toISOString(),
  ...(row.person_id !== null ? { personId: row.person_id } : {}),
  ...(row.reason !== null ? { reason: row.reason } : {}),
});

/** The rule as stored (kind plus params) back into the contract's shape, validated on the way out. */
export const toRuleRecord = (row: RuleRow): RuleRecord => ({
  id: row.id,
  rule: RuleSchema.parse({ kind: row.kind, ...row.params }),
});

const POOL_COLUMNS = `id, name, units, notes`;
const BOOKING_COLUMNS = `id, pool_id, quantity, starts_at, ends_at, person_id, reason`;

export async function selectPools(db: Db): Promise<Resource[]> {
  const { rows } = await db.query<PoolRow>(`SELECT ${POOL_COLUMNS} FROM scheduling_pools ORDER BY name, id`);

  return rows.map(toPool);
}

/**
 * Locks a pool for the rest of the transaction and returns its current row. Every change to a pool's bookings or units takes this lock,
 * so two bookings of one pool are checked one after the other.
 *
 * The lock is a transaction-scoped advisory lock keyed by the pool id, not `SELECT ... FOR UPDATE`. Row-level security applies the
 * UPDATE policy to FOR UPDATE, and that policy admits only owners and admins, so a staff member's booking would find no row. The
 * advisory lock needs only the row to be visible, which the SELECT allows for everyone who may book. The row is read again after the
 * lock, so the units used for the check are the committed ones.
 */
export async function lockPool(db: Db, poolId: string): Promise<Resource> {
  const visible = await selectPoolRow(db, poolId);
  if (visible === null) {
    throw new PoolNotFoundError();
  }
  await db.query(`SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`, [`scheduling_pool:${poolId}`]);
  const current = await selectPoolRow(db, poolId);
  if (current === null) {
    throw new PoolNotFoundError();
  }

  return current;
}

async function selectPoolRow(db: Db, poolId: string): Promise<Resource | null> {
  const { rows } = await db.query<PoolRow>(`SELECT ${POOL_COLUMNS} FROM scheduling_pools WHERE id = $1`, [poolId]);

  return rows.length === 0 ? null : toPool(rows[0]);
}

/**
 * Locks a person (the same advisory approach as lockPool), so two bookings for one person are checked one after the other. The pool is
 * locked first, always; this is the second lock in the same fixed order everywhere in this module.
 */
export async function lockPerson(db: Db, personId: string): Promise<void> {
  const { rows } = await db.query<{ id: string }>(`SELECT id FROM people WHERE id = $1`, [personId]);
  if (rows.length === 0) {
    throw new PersonNotFoundError();
  }
  await db.query(`SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`, [`scheduling_person:${personId}`]);
}

/** Bookings of one pool that overlap [start, end). Touching bookings do not overlap. */
export async function selectPoolBookingsOverlapping(
  db: Db,
  poolId: string,
  startsAt: string,
  endsAt: string,
): Promise<Booking[]> {
  const { rows } = await db.query<BookingRow>(
    `SELECT ${BOOKING_COLUMNS} FROM scheduling_bookings
     WHERE pool_id = $1 AND starts_at < $3::timestamptz AND ends_at > $2::timestamptz`,
    [poolId, startsAt, endsAt],
  );

  return rows.map(toBooking);
}

/** Every booking of one person in the camp. */
export async function selectPersonBookings(db: Db, personId: string): Promise<Booking[]> {
  const { rows } = await db.query<BookingRow>(
    `SELECT ${BOOKING_COLUMNS} FROM scheduling_bookings WHERE person_id = $1`,
    [personId],
  );

  return rows.map(toBooking);
}

export async function selectBookingsInRange(
  db: Db,
  range: { from: string; to: string; poolId?: string },
): Promise<Booking[]> {
  const { rows } = await db.query<BookingRow>(
    `SELECT ${BOOKING_COLUMNS} FROM scheduling_bookings
     WHERE starts_at < $2::timestamptz AND ends_at > $1::timestamptz AND ($3::uuid IS NULL OR pool_id = $3::uuid)
     ORDER BY starts_at, id`,
    [range.from, range.to, range.poolId ?? null],
  );

  return rows.map(toBooking);
}

export async function selectRules(db: Db): Promise<RuleRecord[]> {
  const { rows } = await db.query<RuleRow>(`SELECT id, kind, params FROM scheduling_rules ORDER BY created_at, id`);

  return rows.map(toRuleRecord);
}

export async function requireRule(db: Db, ruleId: string): Promise<void> {
  const { rows } = await db.query<{ id: string }>(`SELECT id FROM scheduling_rules WHERE id = $1`, [ruleId]);
  if (rows.length === 0) {
    throw new RuleNotFoundError();
  }
}
