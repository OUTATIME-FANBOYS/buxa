import { describe, expect, it } from 'vitest';
import { PgClassRepository } from './PgClassRepository';
import { CamperNotFoundError } from './errors';
import { fakeDb } from './__tests__/fakeDb';

const actor = {
  userId: '11111111-1111-4111-8111-111111111111',
  orgId: '22222222-2222-4222-8222-222222222222',
  role: 'owner' as const,
};
const classId = '55555555-5555-4555-8555-555555555555';

describe('PgClassRepository', () => {
  it('runs every read as the request role inside a transaction fixed to the organisation', async () => {
    const { pool, seen } = fakeDb();
    const repo = new PgClassRepository(pool);
    expect(await repo.listSessions(actor.userId, actor.orgId)).toEqual([]);
    const sqls = seen.map(s => s.sql);
    expect(sqls[0]).toBe('BEGIN');
    // The first statement of the transaction, before any read: the restricted role, this person, this camp and the timeouts,
    // all for it only.
    expect(seen[1]?.sql).toContain(
      "SELECT set_config('role', 'buxa_app', true), set_config('app.user_id', $1, true), set_config('app.org_id', $2, true)",
    );
    expect(seen[1]?.params).toEqual([actor.userId, actor.orgId, '15s', '5s', '30s']);
    expect(sqls.at(-1)).toBe('COMMIT');
  });

  it('refuses a malformed organisation id before it opens a connection', async () => {
    const { pool, seen } = fakeDb();
    await expect(
      new PgClassRepository(pool).listSessions('00000000-0000-4000-8000-000000000001', 'not-a-uuid'),
    ).rejects.toThrow('Invalid organisation id');
    expect(seen).toHaveLength(0);
  });

  it('rolls the transaction back when an enrolment is refused, so nothing is written', async () => {
    const { pool, seen } = fakeDb();
    const repo = new PgClassRepository(pool);
    await expect(
      repo.enrol(actor, { classId, camperId: 'not-a-uuid' }, () => {
        throw new Error('the rule must not run for a malformed camper');
      }),
    ).rejects.toBeInstanceOf(CamperNotFoundError);
    const sqls = seen.map(s => s.sql);
    expect(sqls).toContain('ROLLBACK');
    expect(sqls).not.toContain('COMMIT');
    expect(sqls.some(s => s.startsWith('INSERT'))).toBe(false);
  });
});
