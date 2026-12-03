import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '@buxa/db';
import { PgOrgRepository } from './PgOrgRepository';

const url = process.env.DATABASE_URL;

// The camp's time zone decides what "today" and "valid" mean, so it must survive creation, read-back and rename.
describe.skipIf(!url)('PgOrgRepository timezone', () => {
  const pool = new pg.Pool({ connectionString: url });
  const repo = new PgOrgRepository(pool);
  const tag = randomBytes(6).toString('hex');
  let ownerId = '';

  beforeAll(async () => {
    await migrate(pool);
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) VALUES ($1, 'Owner') RETURNING id`,
      [`owner-${tag}@example.test`],
    );
    ownerId = rows[0].id;
  });
  afterAll(async () => {
    await pool.end();
  });

  it('stores the timezone given at creation and returns it from get', async () => {
    const created = await repo.createWithOwner(
      { name: 'Tz camp', slug: `tz-${tag}`, timezone: 'Europe/London' },
      ownerId,
    );
    const org = await repo.get(ownerId, created.id);
    expect(org.timezone).toBe('Europe/London');
  });

  it('defaults to UTC when the column is not given', async () => {
    const { rows } = await pool.query<{ timezone: string }>(
      `INSERT INTO orgs (name, slug) VALUES ('Default', $1) RETURNING timezone`,
      [`tz-default-${tag}`],
    );
    expect(rows[0].timezone).toBe('UTC');
  });

  it('setTimeZone changes the zone and writes one camp.timezone_change entry with both zones', async () => {
    const created = await repo.createWithOwner(
      { name: 'Zone camp', slug: `tz-change-${tag}`, timezone: 'Europe/London' },
      ownerId,
    );
    const actor = { userId: ownerId, orgId: created.id, role: 'owner' as const };
    await repo.setTimeZone(actor, 'America/New_York');
    expect((await repo.get(ownerId, created.id)).timezone).toBe('America/New_York');

    const { rows } = await pool.query<{ data: { from: string; to: string } }>(
      `SELECT data FROM audit_log WHERE org_id = $1 AND action = 'camp.timezone_change'`,
      [created.id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.data).toEqual({ from: 'Europe/London', to: 'America/New_York' });

    await repo.setTimeZone(actor, 'America/New_York');
    const again = await pool.query(`SELECT 1 FROM audit_log WHERE org_id = $1 AND action = 'camp.timezone_change'`, [
      created.id,
    ]);
    expect(again.rowCount).toBe(1);
  });

  it('rename changes the name and keeps the zone', async () => {
    const created = await repo.createWithOwner(
      { name: 'Rename camp', slug: `tz-rename-${tag}`, timezone: 'Europe/London' },
      ownerId,
    );
    const actor = { userId: ownerId, orgId: created.id, role: 'owner' as const };
    await repo.rename(actor, { name: 'Renamed' });
    const after = await repo.get(ownerId, created.id);
    expect(after).toMatchObject({ name: 'Renamed', timezone: 'Europe/London' });
  });
});
