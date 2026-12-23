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
    // The camp role is what the repository sees (visibility and membership changes read it), so it is registered with the actor's role.
    repo.addMember(orgId, userId, role === 'instructor' ? 'viewer' : role);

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
      run: (w, s, a) => w.service.updateTask(a, s.task.id, { expectedVersion: 1, title: 'Renamed' }),
      allowed: ['owner', 'admin', 'staff'],
    },
    {
      name: 'moves a task to another column (tasks:move)',
      run: (w, s, a) => w.service.updateTask(a, s.task.id, { expectedVersion: 1, columnId: s.done.id }),
      allowed: ['owner', 'admin', 'staff'],
    },
    {
      name: 'reads the board change marker (tasks:read)',
      run: (w, s, a) => w.service.boardChanges(a, s.board.id),
      allowed: roles,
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
    {
      name: 'restores a deleted task (tasks:delete)',
      run: async (w, s, a) => {
        await w.service.deleteTask(w.owner, s.task.id);

        return w.service.restoreTask(a, s.task.id);
      },
      allowed: ['owner', 'admin'],
    },
    {
      name: 'renames a column (tasks:manage_board)',
      run: (w, s, a) => w.service.updateColumn(a, s.todo.id, { expectedVersion: 1, name: 'Doing' }),
      allowed: ['owner', 'admin'],
    },
    {
      name: 'moves a column (tasks:manage_board)',
      run: (w, s, a) => w.service.moveColumn(a, s.done.id, { expectedVersion: 1, beforeColumnId: null }),
      allowed: ['owner', 'admin'],
    },
    {
      name: 'deletes a column (tasks:manage_board)',
      run: (w, s, a) => w.service.deleteColumn(a, s.todo.id, { expectedVersion: 1, moveToColumnId: s.done.id }),
      allowed: ['owner', 'admin'],
    },
    {
      name: 'restores a deleted column (tasks:manage_board)',
      run: async (w, s, a) => {
        await w.service.deleteColumn(w.owner, s.todo.id, { expectedVersion: 1, moveToColumnId: s.done.id });

        return w.service.restoreColumn(a, s.todo.id);
      },
      allowed: ['owner', 'admin'],
    },
    {
      name: 'renames a board (tasks:manage_board)',
      run: (w, s, a) => w.service.updateBoard(a, s.board.id, { expectedVersion: 1, name: 'Renamed' }),
      allowed: ['owner', 'admin'],
    },
    {
      name: 'deletes a board (tasks:manage_board)',
      run: (w, s, a) => w.service.deleteBoard(a, s.board.id, { expectedVersion: 1 }),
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
        // A staff login, a viewer or an owner sees a project only as a member, so each one is put on this project first. The matrix then
        // checks the grant, not the visibility (visibility has its own tests in the repository contract).
        if (role === 'staff' || role === 'viewer' || role === 'owner') {
          await world.service.addProjectMember(world.owner, s.board.id, { personId: actor.userId });
        }
        const attempt = c.run(world, s, actor);
        if (may) {
          await attempt;
        } else {
          await expect(attempt).rejects.toMatchObject(forbidden);
        }
      });
    }
  }

  it('refuses the instructor view (an instructor viewer) any read of the board', async () => {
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

describe('KanbanService project members', () => {
  const roles: Role[] = ['owner', 'admin', 'staff', 'viewer'];
  const manage: Role[] = ['owner', 'admin'];
  for (const role of roles) {
    it(`${role} ${manage.includes(role) ? 'may' : 'may not'} add a project member (tasks:manage_board)`, async () => {
      const world = setUp();
      const s = await seeded(world);
      const actor = world.actorFor(role);
      const candidate = world.actorFor('viewer');
      // An owner sees the project only as a member, so the owner is put on it first; the grant is what this test checks.
      if (role === 'owner') {
        await world.service.addProjectMember(world.owner, s.board.id, { personId: actor.userId });
      }
      const attempt = world.service.addProjectMember(actor, s.board.id, { personId: candidate.userId });
      if (manage.includes(role)) {
        await expect(attempt).resolves.toMatchObject({ personId: candidate.userId, role: 'member' });
      } else {
        await expect(attempt).rejects.toMatchObject(forbidden);
      }
    });
  }

  it('lets an admin remove a member, and refuses removing the creator', async () => {
    const world = setUp();
    const s = await seeded(world);
    const candidate = world.actorFor('viewer');
    await world.service.addProjectMember(world.owner, s.board.id, { personId: candidate.userId });

    await world.service.removeProjectMember(world.owner, s.board.id, candidate.userId);
    expect((await world.service.listProjectMembers(world.owner, s.board.id)).map(m => m.personId)).toEqual([
      world.owner.userId,
    ]);
    await expect(world.service.removeProjectMember(world.owner, s.board.id, world.owner.userId)).rejects.toMatchObject({
      kind: 'project-member-refused',
    });
  });

  it('gives a member the list of the project, and an outsider to the project an empty one', async () => {
    const world = setUp();
    const s = await seeded(world);
    const member = world.actorFor('staff');
    const outsider = world.actorFor('staff');
    await world.service.addProjectMember(world.owner, s.board.id, { personId: member.userId });

    expect(await world.service.listProjectMembers(member, s.board.id)).toHaveLength(2);
    expect(await world.service.listProjectMembers(outsider, s.board.id)).toEqual([]);
  });

  it('refuses a person id that is not an id', async () => {
    const world = setUp();
    const s = await seeded(world);

    await expect(
      world.service.addProjectMember(world.owner, s.board.id, { personId: 'nobody' }),
    ).rejects.toBeInstanceOf(KanbanValidationError);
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

describe('KanbanService task versions', () => {
  it('returns ok with the saved task, and raises its version', async () => {
    const world = setUp();
    const s = await seeded(world);

    const outcome = await world.service.updateTask(world.owner, s.task.id, { expectedVersion: 1, title: 'Renamed' });

    expect(outcome).toMatchObject({ kind: 'ok', task: { title: 'Renamed', version: 2 } });
  });

  it('returns a conflict with the current version and task when the version is stale, and writes nothing', async () => {
    const world = setUp();
    const s = await seeded(world);
    await world.service.updateTask(world.owner, s.task.id, { expectedVersion: 1, title: 'Colleague edit' });

    const outcome = await world.service.updateTask(world.owner, s.task.id, {
      expectedVersion: 1,
      columnId: s.done.id,
    });

    expect(outcome).toMatchObject({
      kind: 'conflict',
      currentVersion: 2,
      task: { id: s.task.id, title: 'Colleague edit', columnId: s.todo.id, version: 2 },
    });
    expect((await world.service.listTasks(world.owner, s.board.id))[0]).toMatchObject({
      columnId: s.todo.id,
      version: 2,
    });
  });

  it('refuses an update that does not say which version the client saw', async () => {
    const world = setUp();
    const s = await seeded(world);

    await expect(world.service.updateTask(world.owner, s.task.id, { title: 'No version' })).rejects.toBeInstanceOf(
      KanbanValidationError,
    );
  });

  it('gives the change marker to a viewer, and refuses it to an instructor (who has no board access)', async () => {
    const world = setUp();
    const s = await seeded(world);

    const viewer = world.actorFor('viewer');
    await world.service.addProjectMember(world.owner, s.board.id, { personId: viewer.userId });

    expect(await world.service.boardChanges(viewer, s.board.id)).toMatchObject({ revision: 3 });
    await expect(world.service.boardChanges(world.actorFor('instructor'), s.board.id)).rejects.toMatchObject(forbidden);
  });
});
