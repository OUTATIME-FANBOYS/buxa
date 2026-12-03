import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate, withOrg } from '../src';
import { memberOf } from './support';

// Scheduling resources, bookings and rules (migration 0002). The check constraints, the composite camp keys and the row-level
// rules by role. The over-capacity check is in the repository (a locked pool row), not here, so it is not tested here.
// These need a real Postgres: DATABASE_URL (skipped without one).
const url = process.env.DATABASE_URL;
const MIGRATION = '0002_scheduling_resources_bookings_rules.sql';

describe.skipIf(!url)('scheduling tables (migration 0002): constraints and row-level security', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(6).toString('hex');
  let orgA = '';
  let orgB = '';
  let ownerA = '';
  let adminA = '';
  let staffA = '';
  let viewerA = '';
  let ownerB = '';
  let poolA = '';
  let poolB = '';
  let bookingA = '';

  const asUser = <T>(user: string, org: string, work: (db: pg.PoolClient) => Promise<T>) =>
    withOrg(pool, user, org, work);

  beforeAll(async () => {
    await migrate(pool);
    orgA = (
      await pool.query<{ id: string }>(`INSERT INTO orgs (name, slug) VALUES ('Sched A', $1) RETURNING id`, [
        `sched-a-${tag}`,
      ])
    ).rows[0].id;
    orgB = (
      await pool.query<{ id: string }>(`INSERT INTO orgs (name, slug) VALUES ('Sched B', $1) RETURNING id`, [
        `sched-b-${tag}`,
      ])
    ).rows[0].id;
    ownerA = await memberOf(pool, orgA, 'owner');
    adminA = await memberOf(pool, orgA, 'admin');
    staffA = await memberOf(pool, orgA, 'staff');
    viewerA = await memberOf(pool, orgA, 'viewer');
    ownerB = await memberOf(pool, orgB, 'owner');
    poolA = (
      await pool.query<{ id: string }>(
        `INSERT INTO scheduling_pools (org_id, name, units) VALUES ($1, 'Canoes', 12) RETURNING id`,
        [orgA],
      )
    ).rows[0].id;
    poolB = (
      await pool.query<{ id: string }>(
        `INSERT INTO scheduling_pools (org_id, name, units) VALUES ($1, 'Kayaks', 4) RETURNING id`,
        [orgB],
      )
    ).rows[0].id;
    bookingA = (
      await pool.query<{ id: string }>(
        `INSERT INTO scheduling_bookings (org_id, pool_id, quantity, starts_at, ends_at)
         VALUES ($1, $2, 3, '2027-07-01T09:00:00+10:00', '2027-07-01T11:00:00+10:00') RETURNING id`,
        [orgA, poolA],
      )
    ).rows[0].id;
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = ANY($1)', [[orgA, orgB]]).catch(() => {});
    await pool.end();
  });

  it('the migration is recorded as applied', async () => {
    const { rows } = await pool.query<{ name: string }>('SELECT name FROM schema_migrations WHERE name = $1', [
      MIGRATION,
    ]);
    expect(rows).toHaveLength(1);
  });

  it('refuses a booking of quantity 0', async () => {
    await expect(
      pool.query(
        `INSERT INTO scheduling_bookings (org_id, pool_id, quantity, starts_at, ends_at)
         VALUES ($1, $2, 0, '2027-07-01T09:00:00Z', '2027-07-01T10:00:00Z')`,
        [orgA, poolA],
      ),
    ).rejects.toThrow(/scheduling_bookings_quantity_check/);
  });

  it('refuses a booking whose end is equal to or before its start', async () => {
    await expect(
      pool.query(
        `INSERT INTO scheduling_bookings (org_id, pool_id, quantity, starts_at, ends_at)
         VALUES ($1, $2, 1, '2027-07-01T09:00:00Z', '2027-07-01T09:00:00Z')`,
        [orgA, poolA],
      ),
    ).rejects.toThrow(/scheduling_bookings_times_check/);
    await expect(
      pool.query(
        `INSERT INTO scheduling_bookings (org_id, pool_id, quantity, starts_at, ends_at)
         VALUES ($1, $2, 1, '2027-07-01T09:00:00Z', '2027-07-01T08:00:00Z')`,
        [orgA, poolA],
      ),
    ).rejects.toThrow(/scheduling_bookings_times_check/);
  });

  it('refuses a pool with no units, and a rule of an unknown kind', async () => {
    await expect(
      pool.query(`INSERT INTO scheduling_pools (org_id, name, units) VALUES ($1, 'Empty', 0)`, [orgA]),
    ).rejects.toThrow(/scheduling_pools_units_check/);
    await expect(
      pool.query(`INSERT INTO scheduling_rules (org_id, kind, params) VALUES ($1, 'curfew', '{}')`, [orgA]),
    ).rejects.toThrow(/scheduling_rules_kind_check/);
  });

  it('refuses a booking that names a pool of another camp', async () => {
    await expect(
      pool.query(
        `INSERT INTO scheduling_bookings (org_id, pool_id, quantity, starts_at, ends_at)
         VALUES ($1, $2, 1, '2027-07-01T09:00:00Z', '2027-07-01T10:00:00Z')`,
        [orgA, poolB],
      ),
    ).rejects.toThrow(/scheduling_bookings_org_id_pool_id_fkey/);
  });

  it('a camp sees its own pools, bookings and rules, and another camp sees none of them', async () => {
    const pools = await asUser(ownerB, orgB, db => db.query<{ id: string }>('SELECT id FROM scheduling_pools'));
    expect(pools.rows.map(r => r.id)).toEqual([poolB]);
    const bookings = await asUser(ownerB, orgB, db => db.query<{ id: string }>('SELECT id FROM scheduling_bookings'));
    expect(bookings.rows).toEqual([]);
    const seenFromA = await asUser(ownerA, orgA, db => db.query<{ id: string }>('SELECT id FROM scheduling_pools'));
    expect(seenFromA.rows.map(r => r.id)).toEqual([poolA]);
  });

  it('a user who is a member of the other camp sees nothing of this camp', async () => {
    const rows = await asUser(ownerB, orgA, db => db.query<{ id: string }>('SELECT id FROM scheduling_bookings'));
    expect(rows.rows).toEqual([]);
  });

  it('a viewer sees no pools or bookings (scheduling:read is not granted to viewers)', async () => {
    const pools = await asUser(viewerA, orgA, db => db.query<{ id: string }>('SELECT id FROM scheduling_pools'));
    expect(pools.rows).toEqual([]);
    const bookings = await asUser(viewerA, orgA, db => db.query<{ id: string }>('SELECT id FROM scheduling_bookings'));
    expect(bookings.rows).toEqual([]);
  });

  it('staff can read and book, but cannot create or change a pool', async () => {
    const read = await asUser(staffA, orgA, db => db.query<{ id: string }>('SELECT id FROM scheduling_bookings'));
    expect(read.rows.map(r => r.id)).toEqual([bookingA]);

    await asUser(staffA, orgA, db =>
      db.query(
        `INSERT INTO scheduling_bookings (org_id, pool_id, quantity, starts_at, ends_at)
         VALUES ($1, $2, 1, '2027-07-02T09:00:00Z', '2027-07-02T10:00:00Z')`,
        [orgA, poolA],
      ),
    );

    await expect(
      asUser(staffA, orgA, db =>
        db.query(`INSERT INTO scheduling_pools (org_id, name, units) VALUES ($1, 'Kilns', 2)`, [orgA]),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      asUser(staffA, orgA, db =>
        db.query(`INSERT INTO scheduling_rules (org_id, kind, params) VALUES ($1, 'rest-period', '{"minHours": 8}')`, [
          orgA,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('admin and owner can create and change pools and rules', async () => {
    await asUser(adminA, orgA, db =>
      db.query(`INSERT INTO scheduling_pools (org_id, name, units) VALUES ($1, 'Kilns', 2)`, [orgA]),
    );
    const updated = await asUser(ownerA, orgA, db =>
      db.query(`UPDATE scheduling_pools SET units = 10 WHERE id = $1`, [poolA]),
    );
    expect(updated.rowCount).toBe(1);
    await asUser(ownerA, orgA, db =>
      db.query(`INSERT INTO scheduling_rules (org_id, kind, params) VALUES ($1, 'working-hours', '{"maxHours": 10}')`, [
        orgA,
      ]),
    );
  });

  it('bookings cannot be changed or removed through the request role', async () => {
    await expect(
      asUser(ownerA, orgA, db => db.query(`UPDATE scheduling_bookings SET quantity = 5 WHERE id = $1`, [bookingA])),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asUser(ownerA, orgA, db => db.query(`DELETE FROM scheduling_bookings WHERE id = $1`, [bookingA])),
    ).rejects.toThrow(/permission denied/);
  });
});
