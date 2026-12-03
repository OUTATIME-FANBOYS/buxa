import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '@buxa/db';
import type { Actor } from '@buxa/domain';
import { addPgMember, pgSchedulingFixture } from './pgSchedulingFixture';
import { schedulingRepositoryContract } from './schedulingRepository.contract';
import { PgSchedulingRepository } from './PgSchedulingRepository';

const url = process.env.DATABASE_URL;

// The shared contract, on a real database (through the service), so the locks and row-level security are what is tested here.
describe.skipIf(!url)('PgSchedulingRepository', () => {
  const pool = new pg.Pool({ connectionString: url });
  beforeAll(async () => {
    await migrate(pool);
  });
  afterAll(async () => {
    await pool.end();
  });

  schedulingRepositoryContract(() => pgSchedulingFixture(pool));

  it('lets a staff member book but not manage pools, and a viewer see and do nothing', async () => {
    const fx = await pgSchedulingFixture(pool);
    try {
      const staffId = await addPgMember(pool, fx.orgId, 'staff');
      const viewerId = await addPgMember(pool, fx.orgId, 'viewer');
      const staff: Actor = { userId: staffId, orgId: fx.orgId, role: 'staff' };
      const viewer: Actor = { userId: viewerId, orgId: fx.orgId, role: 'viewer' };
      const canoes = await fx.service.createPool(fx.owner, { name: 'Canoes', units: 2 });

      const booked = await fx.service.createBooking(staff, {
        poolId: canoes.id,
        quantity: 1,
        startsAt: '2027-07-05T09:00:00+10:00',
        endsAt: '2027-07-05T10:00:00+10:00',
      });
      expect(booked, JSON.stringify(booked)).toMatchObject({ ok: true });
      await expect(fx.service.createPool(staff, { name: 'Kayaks', units: 1 })).rejects.toMatchObject({
        statusCode: 403,
      });
      await expect(fx.service.listPools(viewer)).rejects.toMatchObject({ statusCode: 403 });
      // The database refuses the write too, not only the service: the repository is called directly, bypassing the permission check.
      await expect(new PgSchedulingRepository(pool).createPool(staff, { name: 'Kayaks', units: 1 })).rejects.toThrow();
    } finally {
      await fx.close();
    }
  });
});
