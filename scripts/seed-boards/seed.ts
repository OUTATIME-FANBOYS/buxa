import type pg from 'pg';
import type { Actor } from '@buxa/domain';
import type { CampPerson } from '@buxa/contracts';
import { createKanbanService, type KanbanService } from '@buxa/server/kanban/KanbanService';
import { PgKanbanRepository } from '@buxa/server/kanban/PgKanbanRepository';
import { DEFAULT_COLUMNS } from '@buxa/server/kanban/rules';
import { SEED_BOARDS, SEED_MARKER, type SeedBoard, type SeedTask } from './data';

/*
 * Inserts the mock staff boards through the same service the screens use (KanbanService), so every rule the app enforces applies to
 * the seed too: the permission check, the input schemas, the done-column rule and the activity lines. The service has no way to set
 * the seed marker, so after the writes this module tags the rows it created (migration 0009) with the migration login, in one
 * transaction, and checks that every row was tagged.
 */

export interface SeedCamp {
  orgId: string;
  slug: string;
  name: string;
}

export interface PlannedBoard {
  name: string;
  members: string[];
  columns: number;
  tasks: number;
  subtasks: number;
  comments: number;
}

export interface SeedPlan {
  camp: SeedCamp;
  owner: { userId: string; email: string };
  boards: PlannedBoard[];
  totals: { boards: number; columns: number; tasks: number; subtasks: number; comments: number; members: number };
}

export interface PreparedSeed {
  plan: SeedPlan;
  actor: Actor;
  people: CampPerson[];
  boards: readonly SeedBoard[];
}

export class SeedAlreadyRunError extends Error {
  constructor() {
    super('The mock boards are already seeded. Run `npm run seed:boards:reset` first, then seed again.');
  }
}

/** The day `offset` days from `today`, as YYYY-MM-DD. */
export function dayFrom(today: Date, offset: number): string {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + offset));

  return d.toISOString().slice(0, 10);
}

/** The people on a planned board: the creator, then the first `extraMembers` other camp people (by name). */
export function membersFor(board: SeedBoard, people: readonly CampPerson[], ownerId: string): CampPerson[] {
  const others = people.filter(p => p.id !== ownerId);

  return [people.find(p => p.id === ownerId), ...others.slice(0, board.extraMembers)].flatMap(p => (p ? [p] : []));
}

/** Counts what the seed will write, from the mock data alone. Printed before anything is written. */
export function planSeed(
  camp: SeedCamp,
  owner: { userId: string; email: string },
  boards: readonly SeedBoard[],
  people: readonly CampPerson[],
): SeedPlan {
  const planned: PlannedBoard[] = boards.map(board => ({
    name: board.name,
    members: membersFor(board, people, owner.userId).map(p => p.name || '(no name)'),
    columns: DEFAULT_COLUMNS.length,
    tasks: board.tasks.length,
    subtasks: board.tasks.reduce((n, t) => n + (t.subtasks?.length ?? 0), 0),
    comments: board.tasks.reduce((n, t) => n + (t.comments?.length ?? 0), 0),
  }));
  const sum = (pick: (p: PlannedBoard) => number) => planned.reduce((n, p) => n + pick(p), 0);

  return {
    camp,
    owner,
    boards: planned,
    totals: {
      boards: planned.length,
      columns: sum(p => p.columns),
      tasks: sum(p => p.tasks),
      subtasks: sum(p => p.subtasks),
      comments: sum(p => p.comments),
      members: sum(p => p.members.length),
    },
  };
}

interface CampRow {
  id: string;
  slug: string;
  name: string;
}
interface OwnerRow {
  user_id: string;
  email: string;
}

/**
 * Finds the camp to seed and an owner of it to act as. With no --camp, there must be exactly one camp. The actor is an owner of the
 * camp (the owner by email, when one is named), because only owners and admins may create boards.
 */
export async function resolveCamp(
  owner: pg.Pool,
  options: { campSlug?: string; ownerEmail?: string },
): Promise<{ camp: SeedCamp; owner: { userId: string; email: string } }> {
  const camps = await owner.query<CampRow>(
    options.campSlug
      ? 'SELECT id, slug, name FROM orgs WHERE slug = $1'
      : 'SELECT id, slug, name FROM orgs ORDER BY slug',
    options.campSlug ? [options.campSlug] : [],
  );
  if (camps.rows.length === 0) {
    throw new Error('No camp found. Create a camp in the app first, then seed its boards.');
  }
  if (camps.rows.length > 1) {
    throw new Error(`More than one camp: ${camps.rows.map(c => c.slug).join(', ')}. Pass --camp=<slug>.`);
  }
  const [row] = camps.rows;
  const owners = await owner.query<OwnerRow>(
    `SELECT om.user_id, u.email
       FROM org_members om
       JOIN users u ON u.id = om.user_id
      WHERE om.org_id = $1 AND om.role = 'owner'
        AND ($2::text IS NULL OR u.email = $2)
      ORDER BY u.email`,
    [row.id, options.ownerEmail ?? null],
  );
  const chosen = owners.rows[0];
  if (!chosen) {
    throw new Error('That camp has no owner to act as. Add an owner first, or pass --owner=<email>.');
  }

  return {
    camp: { orgId: row.id, slug: row.slug, name: row.name },
    owner: { userId: chosen.user_id, email: chosen.email },
  };
}

/** Whether any board already carries the seed marker. */
export async function seededBoardCount(owner: pg.Pool): Promise<number> {
  const { rows } = await owner.query<{ n: number }>('SELECT count(*)::int AS n FROM projects WHERE seed_marker = $1', [
    SEED_MARKER,
  ]);

  return rows[0]?.n ?? 0;
}

/** Everything the seed needs, read but not written. The CLI prints `plan` and only then calls writeBoardSeed. */
export async function prepareBoardSeed(
  pools: { app: pg.Pool; owner: pg.Pool },
  options: { campSlug?: string; ownerEmail?: string },
  boards: readonly SeedBoard[] = SEED_BOARDS,
): Promise<PreparedSeed> {
  if ((await seededBoardCount(pools.owner)) > 0) {
    throw new SeedAlreadyRunError();
  }
  const { camp, owner } = await resolveCamp(pools.owner, options);
  const actor: Actor = { userId: owner.userId, orgId: camp.orgId, role: 'owner' };
  const service: KanbanService = createKanbanService({ repo: new PgKanbanRepository(pools.app) });
  const people = await service.listCampPeople(actor);

  return { plan: planSeed(camp, owner, boards, people), actor, people, boards };
}

/** Writes the planned boards through the service, then tags every row they created. Returns the counts that were tagged. */
export async function writeBoardSeed(
  pools: { app: pg.Pool; owner: pg.Pool },
  prepared: PreparedSeed,
  today: Date = new Date(),
): Promise<SeedPlan['totals']> {
  const service = createKanbanService({ repo: new PgKanbanRepository(pools.app) });
  const boardIds: string[] = [];
  let taskCount = 0;
  let subtaskCount = 0;
  let commentCount = 0;

  for (const board of prepared.boards) {
    const members = membersFor(board, prepared.people, prepared.actor.userId).map(p => p.id);
    const created = await service.createBoard(prepared.actor, {
      name: board.name,
      description: board.description,
      deadline: board.deadlineInDays === undefined ? null : dayFrom(today, board.deadlineInDays),
      memberIds: members.filter(id => id !== prepared.actor.userId),
    });
    boardIds.push(created.id);
    const columnIds = new Map(created.columns.map(c => [c.name, c.id]));
    for (const task of board.tasks) {
      const columnId = columnIds.get(task.column);
      if (!columnId) {
        throw new Error(`Seed data: "${task.column}" is not a column of ${board.name}.`);
      }
      const saved = await service.createTask(prepared.actor, created.id, taskInput(task, columnId, prepared, today));
      taskCount += 1;
      for (const sub of task.subtasks ?? []) {
        const made = await service.addSubtask(prepared.actor, saved.id, { title: sub.title });
        subtaskCount += 1;
        if (sub.done) {
          await service.toggleSubtask(prepared.actor, saved.id, made.id);
        }
      }
      for (const body of task.comments ?? []) {
        await service.addComment(prepared.actor, saved.id, { body });
        commentCount += 1;
      }
    }
  }

  const counts = {
    boards: boardIds.length,
    columns: boardIds.length * DEFAULT_COLUMNS.length,
    tasks: taskCount,
    subtasks: subtaskCount,
    comments: commentCount,
    members: prepared.plan.totals.members,
  };
  await tagSeedRows(pools.owner, prepared.actor.orgId, boardIds, counts);

  return counts;
}

function taskInput(task: SeedTask, columnId: string, prepared: PreparedSeed, today: Date) {
  const assignee = task.assignee === undefined ? undefined : prepared.people[task.assignee];

  return {
    columnId,
    title: task.title,
    description: task.description ?? '',
    priority: task.priority ?? 'medium',
    assigneeId: assignee?.id ?? null,
    start: task.startInDays === undefined ? null : dayFrom(today, task.startInDays),
    due: task.dueInDays === undefined ? null : dayFrom(today, task.dueInDays),
  };
}

/**
 * Sets the seed marker on every row the seed created, in one transaction. Each count must match what the service returned: a
 * shortfall means the rows were not all visible to this login (row-level security), and the whole tag is rolled back.
 */
export async function tagSeedRows(
  owner: pg.Pool,
  orgId: string,
  boardIds: readonly string[],
  expected: SeedPlan['totals'],
): Promise<void> {
  const client = await owner.connect();
  try {
    await client.query('BEGIN');
    const tag = async (sql: string, want: number, label: string) => {
      const { rowCount } = await client.query(sql, [SEED_MARKER, orgId, boardIds]);
      if (rowCount !== want) {
        throw new Error(`Tagging ${label}: expected ${want} rows, tagged ${rowCount ?? 0}. Nothing was tagged.`);
      }
    };
    await tag(
      'UPDATE projects SET seed_marker = $1 WHERE org_id = $2 AND id = ANY($3::uuid[]) AND seed_marker IS NULL',
      expected.boards,
      'boards',
    );
    await tag(
      'UPDATE project_columns SET seed_marker = $1 WHERE org_id = $2 AND project_id = ANY($3::uuid[]) AND seed_marker IS NULL',
      expected.columns,
      'columns',
    );
    await tag(
      'UPDATE tasks SET seed_marker = $1 WHERE org_id = $2 AND project_id = ANY($3::uuid[]) AND seed_marker IS NULL',
      expected.tasks,
      'tasks',
    );
    await tag(
      `UPDATE subtasks SET seed_marker = $1
        WHERE org_id = $2 AND seed_marker IS NULL
          AND task_id IN (SELECT id FROM tasks WHERE org_id = $2 AND project_id = ANY($3::uuid[]) AND seed_marker = $1)`,
      expected.subtasks,
      'subtasks',
    );
    await tag(
      `UPDATE task_comments SET seed_marker = $1
        WHERE org_id = $2 AND seed_marker IS NULL
          AND task_id IN (SELECT id FROM tasks WHERE org_id = $2 AND project_id = ANY($3::uuid[]) AND seed_marker = $1)`,
      expected.comments,
      'comments',
    );
    await client.query(
      'UPDATE project_activity SET seed_marker = $1 WHERE org_id = $2 AND project_id = ANY($3::uuid[]) AND seed_marker IS NULL',
      [SEED_MARKER, orgId, boardIds],
    );
    await client.query(
      'UPDATE project_members SET seed_marker = $1 WHERE org_id = $2 AND project_id = ANY($3::uuid[]) AND seed_marker IS NULL',
      [SEED_MARKER, orgId, boardIds],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
