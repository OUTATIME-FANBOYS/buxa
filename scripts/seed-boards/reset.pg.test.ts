import { randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '@buxa/db';
import type { Actor, Role } from '@buxa/domain';
import { createKanbanService } from '@buxa/server/kanban/KanbanService';
import { PgKanbanRepository } from '@buxa/server/kanban/PgKanbanRepository';
import { SEED_BOARDS, SEED_MARKER } from './data';
import { prepareBoardSeed, SeedAlreadyRunError, writeBoardSeed } from './seed';
import { resetBoardSeed } from './reset';

// Needs a real database: DATABASE_URL (the app login) and MIGRATION_DATABASE_URL (the migration login), both on the throwaway local
// Postgres. Skipped without them. The seed refuses a second run while any seeded board exists, so each test removes its own camp
// (the camp delete cascades to every row in it) when it ends.

const url = process.env.DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL;

interface Camp {
  orgId: string;
  slug: string;
  owner: Actor;
}

async function insertUser(pool: pg.Pool, email: string, name: string): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(`INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id`, [
    email,
    name,
  ]);

  return rows[0].id;
}

async function addMember(pool: pg.Pool, orgId: string, userId: string, role: Role): Promise<void> {
  await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)`, [orgId, userId, role]);
}

async function createCamp(pool: pg.Pool): Promise<Camp> {
  const tag = randomBytes(6).toString('hex');
  const slug = `seed-test-${tag}`;
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO orgs (name, slug, timezone) VALUES ('Seed test camp', $1, 'Australia/Sydney') RETURNING id`,
    [slug],
  );
  const orgId = rows[0].id;
  const ownerId = await insertUser(pool, `seed-owner-${tag}@example.test`, `Owner ${tag}`);
  const staffId = await insertUser(pool, `seed-staff-${tag}@example.test`, `Staff ${tag}`);
  await addMember(pool, orgId, ownerId, 'owner');
  await addMember(pool, orgId, staffId, 'staff');

  return { orgId, slug, owner: { userId: ownerId, orgId, role: 'owner' } };
}

/** Per table, the rows of one camp that carry the seed marker and the rows that do not. */
async function countRows(pool: pg.Pool, orgId: string) {
  const { rows } = await pool.query<{ table_name: string; seeded: number; other: number }>(
    `SELECT x.table_name,
            count(*) FILTER (WHERE x.seed_marker = $2)::int AS seeded,
            count(*) FILTER (WHERE x.seed_marker IS NULL)::int AS other
       FROM (
         SELECT 'boards' AS table_name, seed_marker FROM projects WHERE org_id = $1
         UNION ALL SELECT 'project_columns', seed_marker FROM project_columns WHERE org_id = $1
         UNION ALL SELECT 'tasks', seed_marker FROM tasks WHERE org_id = $1
         UNION ALL SELECT 'subtasks', seed_marker FROM subtasks WHERE org_id = $1
         UNION ALL SELECT 'task_comments', seed_marker FROM task_comments WHERE org_id = $1
         UNION ALL SELECT 'project_members', seed_marker FROM project_members WHERE org_id = $1
       ) x
      GROUP BY x.table_name`,
    [orgId, SEED_MARKER],
  );

  const byTable: Record<string, { seeded: number; other: number }> = {
    boards: { seeded: 0, other: 0 },
    project_columns: { seeded: 0, other: 0 },
    tasks: { seeded: 0, other: 0 },
    subtasks: { seeded: 0, other: 0 },
    task_comments: { seeded: 0, other: 0 },
    project_members: { seeded: 0, other: 0 },
  };
  for (const r of rows) {
    byTable[r.table_name] = { seeded: r.seeded, other: r.other };
  }

  return byTable;
}

describe.skipIf(!url || !migrationUrl)('board seed and reset on Postgres (seed marker, migration 0009)', () => {
  let app: pg.Pool;
  let owner: pg.Pool;
  let camps: Camp[] = [];

  beforeAll(async () => {
    owner = new pg.Pool({ connectionString: migrationUrl, max: 3 });
    app = new pg.Pool({ connectionString: url, max: 3 });
    await migrate(owner);
  });

  afterEach(async () => {
    for (const camp of camps) {
      await owner.query('DELETE FROM orgs WHERE id = $1', [camp.orgId]);
    }
    camps = [];
  });

  afterAll(async () => {
    await Promise.all([app?.end(), owner?.end()]);
  });

  async function newSeededCamp(): Promise<Camp> {
    const camp = await createCamp(owner);
    camps.push(camp);
    const pools = { app, owner };
    const prepared = await prepareBoardSeed(pools, { campSlug: camp.slug });
    await writeBoardSeed(pools, prepared, new Date('2027-01-15T00:00:00Z'));

    return camp;
  }

  it('seeds the mock boards through the service and tags every row it created', async () => {
    const camp = await newSeededCamp();

    const rows = await countRows(owner, camp.orgId);
    expect(rows.boards).toEqual({ seeded: SEED_BOARDS.length, other: 0 });
    expect(rows.tasks.seeded).toBe(SEED_BOARDS.reduce((n, b) => n + b.tasks.length, 0));
    expect(rows.tasks.other).toBe(0);
    expect(rows.project_columns).toEqual({ seeded: SEED_BOARDS.length * 5, other: 0 });
  });

  it('refuses to seed again while the seeded boards exist', async () => {
    const camp = await newSeededCamp();
    await expect(prepareBoardSeed({ app, owner }, { campSlug: camp.slug })).rejects.toBeInstanceOf(SeedAlreadyRunError);
  });

  it('a dry run deletes nothing and reports what a real run deletes', async () => {
    const camp = await newSeededCamp();
    const before = await countRows(owner, camp.orgId);

    const plan = await resetBoardSeed(owner, { dryRun: true });

    expect(plan.dryRun).toBe(true);
    expect(plan.deleted.boards).toBe(SEED_BOARDS.length);
    expect(await countRows(owner, camp.orgId)).toEqual(before);
  });

  it('deletes only the seed rows, and keeps every row a person created', async () => {
    const camp = await newSeededCamp();
    const service = createKanbanService({ repo: new PgKanbanRepository(app) });
    const boards = await service.listBoards(camp.owner);
    const [seededBoard, otherSeededBoard] = boards;

    // A person comments on a seeded task, adds a task to a seeded column, and makes a board of their own.
    const seededTask = (await service.listTasks(camp.owner, seededBoard.id))[0];
    await service.addComment(camp.owner, seededTask.id, { body: 'Kept: a person wrote this.' });
    await service.createTask(camp.owner, otherSeededBoard.id, {
      columnId: otherSeededBoard.columns[0].id,
      title: 'Kept: a person added this task',
      description: '',
      priority: 'medium',
      assigneeId: null,
      start: null,
      due: null,
    });
    const own = await service.createBoard(camp.owner, { name: 'Kept: manual board', description: '' });
    await service.createTask(camp.owner, own.id, {
      columnId: own.columns[0].id,
      title: 'Kept: manual task',
      description: '',
      priority: 'low',
      assigneeId: null,
      start: null,
      due: null,
    });
    const otherBefore = await countRows(owner, camp.orgId);

    const result = await resetBoardSeed(owner, { dryRun: false });

    expect(result.dryRun).toBe(false);
    // Both seeded boards hold a person's row, so both stay. The seed rows nobody depends on are gone.
    expect(result.kept.boards).toBe(2);
    const after = await countRows(owner, camp.orgId);
    expect(after.boards).toEqual({ seeded: 2, other: 1 });
    expect(after.task_comments).toEqual({ seeded: 0, other: otherBefore.task_comments.other });
    expect(after.tasks.other).toBe(otherBefore.tasks.other);
    expect(after.project_columns.other).toBe(otherBefore.project_columns.other);

    // The rows a person wrote are all still there, with their text.
    const { rows: kept } = await owner.query<{ title: string }>(
      `SELECT title FROM tasks WHERE org_id = $1 AND seed_marker IS NULL ORDER BY title`,
      [camp.orgId],
    );
    expect(kept.map(r => r.title)).toEqual(['Kept: a person added this task', 'Kept: manual task']);
    const { rows: comments } = await owner.query<{ body: string }>(
      `SELECT body FROM task_comments WHERE org_id = $1 AND seed_marker IS NULL`,
      [camp.orgId],
    );
    expect(comments.map(c => c.body)).toEqual(['Kept: a person wrote this.']);
  });

  it('removes every seed row when nobody has added to the seed, and leaves a board a person made alone', async () => {
    const camp = await newSeededCamp();
    const service = createKanbanService({ repo: new PgKanbanRepository(app) });
    const own = await service.createBoard(camp.owner, { name: 'Untouched board', description: '' });

    const result = await resetBoardSeed(owner, { dryRun: false });

    expect(result.deleted.boards).toBe(SEED_BOARDS.length);
    expect(result.kept.boards).toBe(0);
    const after = await countRows(owner, camp.orgId);
    expect(after.boards).toEqual({ seeded: 0, other: 1 });
    expect(after.tasks.seeded).toBe(0);
    expect(after.project_columns).toEqual({ seeded: 0, other: 5 });
    const { rows } = await owner.query<{ id: string }>('SELECT id FROM projects WHERE org_id = $1', [camp.orgId]);
    expect(rows.map(r => r.id)).toEqual([own.id]);
  });
});
