import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { createClassFixture } from '../classes/__tests__/pgClassFixture';
import { PgOrgRepository } from '../orgs/PgOrgRepository';
import { createSchedulingService } from './createSchedulingService';
import { PgSchedulingRepository } from './PgSchedulingRepository';
import type { SchedulingFixture } from './schedulingRepository.contract';

/** A Postgres scheduling service on a fresh camp (camp A, Sydney time) with an owner, and a second camp. Rows go through the adapter. */
export async function pgSchedulingFixture(pool: Pool): Promise<SchedulingFixture & { orgId: string }> {
  const classes = await createClassFixture(pool);
  const service = createSchedulingService({
    repo: new PgSchedulingRepository(pool),
    orgs: new PgOrgRepository(pool),
  });

  return {
    service,
    owner: classes.actor,
    otherOwner: classes.otherActor,
    orgId: classes.orgA,
    person: () => classes.addPerson(classes.orgA, '1990-01-01'),
    close: () => classes.close(),
  };
}

/** A user with a membership of the camp at this role, so a test can act as staff or a viewer under row-level security. */
export async function addPgMember(pool: Pool, orgId: string, role: 'staff' | 'viewer'): Promise<string> {
  const tag = randomBytes(6).toString('hex');
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO users (email, name) VALUES ($1, 'Scheduling test member') RETURNING id`,
    [`member-${tag}@example.test`],
  );
  const userId = rows[0].id;
  await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)`, [orgId, userId, role]);

  return userId;
}
