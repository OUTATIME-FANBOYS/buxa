import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import { PgAttendanceRepository } from '../../attendance/PgAttendanceRepository';
import { createClassFixture, type ClassFixture } from '../../classes/__tests__/pgClassFixture';
import { closeCamperVisitsAt } from '../../attendance/autoCheckOut';

/*
 * The 23:00 check-out in Postgres: the camper's visit closes once, the owner gets one notification with the count, and a second run
 * closes and notifies nothing. Needs DATABASE_URL.
 */

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('scheduled 23:00 check-out in Postgres', () => {
  const pool = new pg.Pool({ connectionString: url });
  let fixture: ClassFixture;
  let repo: PgAttendanceRepository;

  beforeAll(async () => {
    await migrate(pool);
    fixture = await createClassFixture(pool);
    repo = new PgAttendanceRepository(pool);
  });
  afterAll(async () => {
    await fixture.close();
  });

  it('closes a camper visit at 23:00 once, and writes one notification with the count', async () => {
    const { actor, orgA } = fixture;
    const cara = await fixture.addPerson(orgA, '2014-03-01', 'Cara');
    await withOrg(pool, actor.userId, orgA, async db => {
      await db.query(`INSERT INTO person_roles (org_id, person_id, role) VALUES ($1, $2, 'camper')`, [orgA, cara]);
      await db.query(
        `INSERT INTO check_ins (org_id, person_id, checked_in_at, checked_in_by, method)
         VALUES ($1, $2, '2027-07-10T08:00:00Z', $3, 'qr')`,
        [orgA, cara, actor.userId],
      );
    });
    const camp = { orgId: orgA, userId: actor.userId, timezone: 'Europe/London' };
    const now = new Date('2027-07-10T22:00:00Z');

    expect(await closeCamperVisitsAt(repo, camp, now)).toBe(1);
    expect(await closeCamperVisitsAt(repo, camp, now)).toBe(0);

    const counted = await withOrg(pool, actor.userId, orgA, db =>
      db.query<{ n: string; checked_out: string }>(
        `SELECT (SELECT count(*)::text FROM notifications WHERE title LIKE '23:00 check-out: 1 camper was%') AS n,
                (SELECT to_char(checked_out_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') FROM check_ins
                  WHERE org_id = $1 AND person_id = $2) AS checked_out`,
        [orgA, cara],
      ),
    );
    expect(counted.rows[0]).toEqual({ n: '1', checked_out: '2027-07-10T22:00:00' });
  });
});
