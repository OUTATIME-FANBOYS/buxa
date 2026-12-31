import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '@buxa/db';
import { createPgFixture } from '../../people/__tests__/pgFixture';
import { attendanceRepositoryContract } from './attendanceRepository.contract';

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('AttendanceRepository on Postgres', () => {
  const pool = new pg.Pool({ connectionString: url });
  beforeAll(async () => {
    await migrate(pool);
  });
  afterAll(async () => {
    await pool.end();
  });
  attendanceRepositoryContract(() => createPgFixture(pool));

  it('names only the camp members asked for, as the log shows who checked someone in', async () => {
    const fx = await createPgFixture(pool);
    try {
      const names = (ids: string[]) => fx.repos.orgs.memberNames(fx.actor.userId, fx.actor.orgId, ids);

      const found = await names([fx.actor.userId, fx.otherActor.userId, randomUUID()]);

      expect(found.map(m => m.id)).toEqual([fx.actor.userId]);
      expect(found[0].name).not.toBe('');
      expect(await names([])).toEqual([]);
    } finally {
      await fx.close();
    }
  });
});
