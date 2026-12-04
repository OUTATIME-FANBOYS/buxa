import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Actor, Role } from '@buxa/domain';
import { createKanbanService, type KanbanService } from './KanbanService';
import { InMemoryKanbanRepository } from './InMemoryKanbanRepository';
import { KanbanValidationError } from './errors';
import type { Board, Task } from '@buxa/contracts';

// What the service does for a screen: the permission check runs first (a denial is a 403), then the contract schema, then the
// repository. The matrix below is the tasks:* grants in libs/domain/src/permissions.ts, one row per role and action.

interface World {
  service: KanbanService;
  repo: InMemoryKanbanRepository;
  owner: Actor;
  actorFor(role: Role | 'instructor'): Actor;
}

function setUp(): World {
  const repo = new InMemoryKanbanRepository();
  const service = createKanbanService({ repo });
  const orgId = randomUUID();
  const actorFor = (role: Role | 'instructor'): Actor => {
    const userId = randomUUID();
    repo.addMember(orgId, userId);

    return role === 'instructor' ? { userId, orgId, role: 'viewer', instructor: true } : { userId, orgId, role };
  };
  const owner = actorFor('owner');

  return { service, repo, owner, actorFor };
}

const forbidden = { statusCode: 403 };

/** A board with a To Do column and one task in it, made by the owner, so each role has something to act on. */
async function seeded(world: World) {
  const board: Board = await world.service.createBoard(world.owner, { name: 'Summer 2027', description: '' });
  const todo = board.columns.find(c => c.name === 'To Do');
  const done = board.columns.find(c => c.name === 'Done');
  if (!todo || !done) {
    throw new Error('default columns missing');
  }
  const task: Task = await world.service.createTask(world.owner, board.id, {
    columnId: todo.id,
    title: 'Book the bus',
  });

  return { board, todo, done, task };
}

describe('KanbanService permissions by role', () => {
  type Case = {
    name: string;
    run: (w: World, s: Awaited<ReturnType<typeof seeded>>, actor: Actor) => Promise<unknown>;
    allowed: Role[];
  };
  const roles: Role[] = ['owner', 'admin', 'staff', 'viewer'];

  // Each action, and the access levels the grant matrix allows it to.
  const cases: Case[] = [
    { name: 'reads the boards (tasks:read)', run: (w, _s, a) => w.service.listBoards(a), allowed: roles },
    {
      name: 'reads the tasks of a board (tasks:read)',
      run: (w, s, a) => w.service.listTasks(a, s.board.id),
      allowed: roles,
    },
    {
      name: 'creates a task (tasks:create)',
      run: (w, s, a) => w.service.createTask(a, s.board.id, { columnId: s.todo.id, title: 'New' }),
      allowed: ['owner', 'admin', 'staff'],
    },
    {
      name: 'edits a task (tasks:update)',
      run: (w, s, a) => w.service.updateTask(a, s.task.id, { title: 'Renamed' }),
      allowed: ['owner', 'admin', 'staff'],
    },
    {
      name: 'moves a task to another column (tasks:move)',
      run: (w, s, a) => w.service.updateTask(a, s.task.id, { columnId: s.done.id }),
      allowed: ['owner', 'admin', 'staff'],
    },
    {
      name: 'comments on a task (tasks:comment)',
      run: (w, s, a) => w.service.addComment(a, s.task.id, { body: 'Confirmed' }),
      allowed: ['owner', 'admin', 'staff'],
    },
    {
      name: 'adds a subtask (tasks:update)',
      run: (w, s, a) => w.service.addSubtask(a, s.task.id, { title: 'Call the operator' }),
      allowed: ['owner', 'admin', 'staff'],
    },
    {
      name: 'creates a board (tasks:manage_board)',
      run: (w, _s, a) => w.service.createBoard(a, { name: 'Another', description: '' }),
      allowed: ['owner', 'admin'],
    },
    {
      name: 'adds a column (tasks:manage_board)',
      run: (w, s, a) => w.service.createColumn(a, s.board.id, { name: 'Waiting', kind: 'active' }),
      allowed: ['owner', 'admin'],
    },
    {
      name: 'deletes a task (tasks:delete)',
      run: (w, s, a) => w.service.deleteTask(a, s.task.id),
      allowed: ['owner', 'admin'],
    },
  ];

  for (const c of cases) {
    for (const role of roles) {
      const may = c.allowed.includes(role);
      it(`${role} ${may ? 'may' : 'may not'} ${c.name}`, async () => {
        const world = setUp();
        const s = await seeded(world);
        const actor = world.actorFor(role);
        const attempt = c.run(world, s, actor);
        if (may) {
          await attempt;
        } else {
          await expect(attempt).rejects.toMatchObject(forbidden);
        }
      });
    }
  }

  it('refuses the teaching view (an instructor viewer) any read of the board', async () => {
    const world = setUp();
    await seeded(world);
    await expect(world.service.listBoards(world.actorFor('instructor'))).rejects.toMatchObject(forbidden);
  });

  it('refuses every change in an archived camp, even to the owner', async () => {
    const world = setUp();
    const s = await seeded(world);
    const archived: Actor = { ...world.owner, archived: true };

    await expect(
      world.service.createTask(archived, s.board.id, { columnId: s.todo.id, title: 'Late' }),
    ).rejects.toMatchObject(forbidden);
    await expect(world.service.listBoards(archived)).resolves.toHaveLength(1);
  });
});

describe('KanbanService input', () => {
  it('refuses a task with a field outside the spec, such as a child’s name (the schema is strict)', async () => {
    const world = setUp();
    const s = await seeded(world);

    for (const extra of [
      { childName: 'Sam Smith' },
      { guardianEmail: 'parent@example.test' },
      { medicalNotes: 'Asthma' },
      { camperId: randomUUID() },
    ]) {
      await expect(
        world.service.createTask(world.owner, s.board.id, { columnId: s.todo.id, title: 'Ok', ...extra }),
      ).rejects.toBeInstanceOf(KanbanValidationError);
    }
    expect(await world.service.listTasks(world.owner, s.board.id)).toHaveLength(1);
  });

  it('refuses a title that is blank or longer than 140 characters, with the message the form shows', async () => {
    const world = setUp();
    const s = await seeded(world);

    await expect(
      world.service.createTask(world.owner, s.board.id, { columnId: s.todo.id, title: '   ' }),
    ).rejects.toMatchObject({ message: 'A task needs a title.' });
    await expect(
      world.service.createTask(world.owner, s.board.id, { columnId: s.todo.id, title: 'x'.repeat(141) }),
    ).rejects.toMatchObject({ message: 'Keep titles under 140 characters.' });
  });

  it('refuses a due date before the start date', async () => {
    const world = setUp();
    const s = await seeded(world);

    await expect(
      world.service.createTask(world.owner, s.board.id, {
        columnId: s.todo.id,
        title: 'Late',
        start: '2027-07-10',
        due: '2027-07-01',
      }),
    ).rejects.toMatchObject({ message: 'Due date can’t be before the start date.' });
  });

  it('refuses a day that does not exist (2027-02-30)', async () => {
    const world = setUp();
    const s = await seeded(world);

    await expect(
      world.service.createTask(world.owner, s.board.id, { columnId: s.todo.id, title: 'Odd', due: '2027-02-30' }),
    ).rejects.toBeInstanceOf(KanbanValidationError);
  });

  it('checks the permission before the input, so a viewer learns nothing from a bad input', async () => {
    const world = setUp();
    const s = await seeded(world);
    const viewer = world.actorFor('viewer');

    await expect(
      world.service.createTask(viewer, s.board.id, { columnId: s.todo.id, title: '' }),
    ).rejects.toMatchObject(forbidden);
  });
});
