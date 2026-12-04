import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import type { Actor, Role } from '@buxa/domain';
import { kanbanRepositoryContract, type KanbanFixture } from './kanbanRepository.contract';
import { PgKanbanRepository } from './PgKanbanRepository';
import { TaskNotFoundError } from './errors';

const url = process.env.DATABASE_URL;

/** Two camps with random slugs. Camp A has an owner and a staff member; camp B has an owner who is not in camp A. */
async function createFixture(pool: pg.Pool): Promise<KanbanFixture & { viewer: Actor; staff: Actor }> {
  const tag = randomBytes(6).toString('hex');
  const orgA = await insertCamp(pool, `board-a-${tag}`);
  const orgB = await insertCamp(pool, `board-b-${tag}`);
  const ownerA = await insertUser(pool, `owner-a-${tag}@example.test`);
  const ownerB = await insertUser(pool, `owner-b-${tag}@example.test`);
  const staffA = await insertUser(pool, `staff-a-${tag}@example.test`);
  const viewerA = await insertUser(pool, `viewer-a-${tag}@example.test`);
  await addMember(pool, orgA, ownerA, 'owner');
  await addMember(pool, orgA, staffA, 'staff');
  await addMember(pool, orgA, viewerA, 'viewer');
  await addMember(pool, orgB, ownerB, 'owner');

  return {
    repo: new PgKanbanRepository(pool),
    actor: { userId: ownerA, orgId: orgA, role: 'owner' },
    otherActor: { userId: ownerB, orgId: orgB, role: 'owner' },
    memberId: staffA,
    staff: { userId: staffA, orgId: orgA, role: 'staff' },
    viewer: { userId: viewerA, orgId: orgA, role: 'viewer' },
    close: async () => {
      await pool.query('DELETE FROM orgs WHERE id = ANY($1::uuid[])', [[orgA, orgB]]);
    },
  };
}

async function insertCamp(pool: pg.Pool, slug: string): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO orgs (name, slug, timezone) VALUES ('Board test camp', $1, 'Australia/Sydney') RETURNING id`,
    [slug],
  );

  return rows[0].id;
}

async function insertUser(pool: pg.Pool, email: string): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO users (email, name) VALUES ($1, 'Board tester') RETURNING id`,
    [email],
  );

  return rows[0].id;
}

async function addMember(pool: pg.Pool, orgId: string, userId: string, role: Role): Promise<void> {
  await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)`, [orgId, userId, role]);
}

describe.skipIf(!url)('PgKanbanRepository', () => {
  const pool = new pg.Pool({ connectionString: url });
  beforeAll(async () => {
    await migrate(pool);
  });
  afterAll(async () => {
    await pool.end();
  });

  // The shared contract, on a real database: row-level security, the foreign keys and the check constraints apply here.
  kanbanRepositoryContract(() => createFixture(pool));

  describe('row-level security', () => {
    it('hides another camp’s boards and tasks, whichever camp the request names', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.otherActor, {
          name: 'Camp B only',
          description: '',
          deadline: null,
        });

        expect(await fx.repo.listBoards(fx.actor.userId, fx.actor.orgId)).toEqual([]);
        expect(await fx.repo.listBoards(fx.actor.userId, fx.otherActor.orgId)).toEqual([]);
        expect((await fx.repo.listBoards(fx.otherActor.userId, fx.otherActor.orgId)).map(b => b.name)).toEqual([
          'Camp B only',
        ]);

        const direct = await withOrg(pool, fx.actor.userId, fx.actor.orgId, db =>
          db.query<{ n: number }>(`SELECT count(*)::int AS n FROM boards WHERE id = $1`, [board.id]),
        );
        expect(direct.rows[0].n).toBe(0);
      } finally {
        await fx.close();
      }
    });

    it('lets a viewer read the board but not write to it (the database refuses the insert)', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, { name: 'Camp A', description: '', deadline: null });
        expect((await fx.repo.listBoards(fx.viewer.userId, fx.viewer.orgId)).map(b => b.id)).toEqual([board.id]);

        const todo = board.columns.find(c => c.name === 'To Do');
        await expect(
          fx.repo.createTask(fx.viewer, board.id, {
            columnId: todo?.id ?? '',
            title: 'Not allowed',
            description: '',
            priority: 'medium',
            assigneeId: null,
            start: null,
            due: null,
          }),
        ).rejects.toThrow(/row-level security/);
      } finally {
        await fx.close();
      }
    });

    it('lets staff create a task but not delete one (tasks:delete is admin and up)', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, { name: 'Camp A', description: '', deadline: null });
        const todo = board.columns.find(c => c.name === 'To Do')?.id ?? '';
        const task = await fx.repo.createTask(fx.staff, board.id, {
          columnId: todo,
          title: 'Staff task',
          description: '',
          priority: 'medium',
          assigneeId: null,
          start: null,
          due: null,
        });

        await expect(fx.repo.deleteTask(fx.staff, task.id)).rejects.toBeInstanceOf(TaskNotFoundError);
        expect(await fx.repo.listTasks(fx.staff.userId, fx.staff.orgId, board.id)).toHaveLength(1);
      } finally {
        await fx.close();
      }
    });

    it('lets staff add a task but not create a board (tasks:manage_board is admin and up)', async () => {
      const fx = await createFixture(pool);
      try {
        await expect(
          fx.repo.createBoard(fx.staff, { name: 'Staff board', description: '', deadline: null }),
        ).rejects.toThrow(/row-level security/);
      } finally {
        await fx.close();
      }
    });

    it('keeps the activity log append-only: the request role cannot update or delete a line', async () => {
      const fx = await createFixture(pool);
      try {
        await fx.repo.createBoard(fx.actor, { name: 'Camp A', description: '', deadline: null });
        await expect(
          withOrg(pool, fx.actor.userId, fx.actor.orgId, db => db.query(`UPDATE board_activity SET verb = 'edited'`)),
        ).rejects.toThrow(/permission denied/);
        await expect(
          withOrg(pool, fx.actor.userId, fx.actor.orgId, db => db.query(`DELETE FROM board_activity`)),
        ).rejects.toThrow(/permission denied/);
      } finally {
        await fx.close();
      }
    });
  });
});
