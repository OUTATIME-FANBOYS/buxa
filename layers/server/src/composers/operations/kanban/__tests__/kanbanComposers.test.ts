import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor, Role } from '@buxa/domain';
import { createKanbanService, type KanbanService } from '../../../../kanban/KanbanService';
import { InMemoryKanbanRepository } from '../../../../kanban/InMemoryKanbanRepository';

// The staff board composers end to end, without a database: the real service over the in-memory repository, reached through the
// runtime the composers read. The camp and the signed-in person come from the same currentActor the other composers use.

const h = vi.hoisted(() => ({
  actor: null as Actor | null,
  service: null as KanbanService | null,
}));

vi.mock('../../../../shared/runtime', () => ({
  getRuntime: () => ({ services: { kanban: h.service } }),
}));
vi.mock('../../../admin/people/camp', async () => {
  const { settle } = await import('@buxa/domain');

  return { currentActor: () => settle(() => h.actor) };
});

const { loadBoards } = await import('../loadBoards');
const { loadBoard } = await import('../loadBoard');
const { loadActivity } = await import('../loadActivity');
const { loadBoardChanges } = await import('../loadBoardChanges');
const { createBoardAction } = await import('../createBoardAction');
const { createColumnAction, updateColumnAction, moveColumnAction, deleteColumnAction, restoreColumnAction } =
  await import('../columnActions');
const { updateBoardAction, deleteBoardAction } = await import('../boardActions');
const { createTaskAction, updateTaskAction, moveTaskAction, deleteTaskAction, restoreTaskAction } =
  await import('../taskActions');
const { addCommentAction, addSubtaskAction, toggleSubtaskAction } = await import('../taskDetailActions');
const { NO_CAMP, BAD_ID } = await import('../failures');

const FORBIDDEN_MESSAGE = 'Your role cannot do this';

let repo: InMemoryKanbanRepository;
let orgId: string;
/** The board the seed made, and the admin who made it. Staff, viewers and owners see a project only as members, so each one who signs in
 * is added to the seed board: these tests check what a role may do on a board it can see, not whether it can see it. */
let seed: { admin: Actor; boardId: string } | null = null;

/** Signs the person in as `role` in the test camp. Each call is a new person in that camp. */
function signedInAs(role: Role): Actor {
  const userId = randomUUID();
  repo.addMember(orgId, userId, role);
  h.actor = { userId, orgId, role };
  if (seed && role !== 'admin') {
    // Synchronous in the in-memory adapter: the membership row exists before the next call.
    void repo.addProjectMember(seed.admin, seed.boardId, userId);
  }

  return h.actor;
}

beforeEach(() => {
  repo = new InMemoryKanbanRepository();
  h.service = createKanbanService({ repo });
  orgId = randomUUID();
  h.actor = null;
  seed = null;
});

/** An admin makes a board; the rest of the tests act on its columns and tasks. */
async function seedBoard() {
  signedInAs('admin');
  const created = await createBoardAction({ name: 'Summer 2027', description: '' });
  if (created.kind !== 'ok') {
    throw new Error('the seed board was refused');
  }
  const board = created.value;
  const todo = board.columns.find(c => c.name === 'To Do');
  if (!todo) {
    throw new Error('the default board has no To Do column');
  }
  if (!h.actor) {
    throw new Error('the seed admin is not signed in');
  }
  seed = { admin: h.actor, boardId: board.id };

  return { board, todo };
}

describe('staff board loaders', () => {
  it('lists the camp boards and loads one board with its tasks for a viewer', async () => {
    const { board, todo } = await seedBoard();
    signedInAs('viewer');
    const task = await createTaskAction(board.id, { columnId: todo.id, title: 'Book the field' });
    expect(task.kind).toBe('forbidden');

    const boards = await loadBoards();
    expect(boards).toEqual({ ok: true, value: [expect.objectContaining({ id: board.id, name: 'Summer 2027' })] });

    const loaded = await loadBoard(board.id);
    expect(loaded.ok && loaded.value.board.id).toBe(board.id);
    expect(loaded.ok && loaded.value.tasks).toEqual([]);
    const activity = await loadActivity(board.id);
    expect(activity.ok).toBe(true);
  });

  it('answers not-found for a board that is not in the camp, and for an id that is not a UUID', async () => {
    await seedBoard();
    signedInAs('viewer');

    expect(await loadBoard(randomUUID())).toEqual({ ok: false, reason: 'not-found' });
    expect(await loadBoard('../etc')).toEqual({ ok: false, reason: 'not-found' });
  });

  it('answers not-found when the person has no camp selected', async () => {
    h.actor = null;

    expect(await loadBoards()).toEqual({ ok: false, reason: 'not-found' });
  });
});

describe('staff board actions: happy path', () => {
  it('an admin creates a board, a column, a task, a comment and a subtask, then moves and toggles', async () => {
    const { board, todo } = await seedBoard();
    signedInAs('admin');

    const column = await createColumnAction(board.id, { name: 'Review', kind: 'active' });
    expect(column.kind).toBe('ok');

    const created = await createTaskAction(board.id, { columnId: todo.id, title: 'Confirm the buses' });
    if (created.kind !== 'ok') {
      throw new Error('the task was refused');
    }
    const taskId = created.value.id;

    const comment = await addCommentAction(taskId, { body: 'Called the operator.' });
    expect(comment.kind === 'ok' && comment.value.body).toBe('Called the operator.');

    const subtask = await addSubtaskAction(taskId, { title: 'Send the route' });
    if (subtask.kind !== 'ok') {
      throw new Error('the subtask was refused');
    }
    expect(await toggleSubtaskAction(taskId, subtask.value.id)).toMatchObject({
      kind: 'ok',
      value: { id: subtask.value.id, done: true },
    });

    if (column.kind !== 'ok') {
      throw new Error('the column was refused');
    }
    const moved = await moveTaskAction(taskId, { columnId: column.value.id, expectedVersion: 1 });
    expect(moved).toMatchObject({ kind: 'ok', value: { id: taskId, columnId: column.value.id, version: 2 } });

    const edited = await updateTaskAction(taskId, { expectedVersion: 2, title: 'Confirm the coaches' });
    expect(edited).toMatchObject({ kind: 'ok', value: { title: 'Confirm the coaches' } });

    const deleted = await deleteTaskAction(taskId);
    expect(deleted).toEqual({ kind: 'ok', value: undefined });
  });

  it('a staff member creates a task, but cannot delete one (only admins delete)', async () => {
    const { board, todo } = await seedBoard();
    signedInAs('staff');

    const created = await createTaskAction(board.id, { columnId: todo.id, title: 'Order lanyards' });
    expect(created.kind).toBe('ok');
    if (created.kind !== 'ok') {
      throw new Error('unreachable');
    }

    expect(await deleteTaskAction(created.value.id)).toEqual({ kind: 'forbidden', message: FORBIDDEN_MESSAGE });
  });

  it('a column change needs tasks:manage_board; a staff member is refused', async () => {
    const { board } = await seedBoard();
    signedInAs('staff');

    expect(await createColumnAction(board.id, { name: 'Review', kind: 'active' })).toEqual({
      kind: 'forbidden',
      message: FORBIDDEN_MESSAGE,
    });
  });

  it('answers invalid, with the service message, when the input is not valid', async () => {
    const { board, todo } = await seedBoard();
    signedInAs('staff');

    const result = await createTaskAction(board.id, { columnId: todo.id, title: '' });
    expect(result.kind).toBe('invalid');
    expect(result.kind === 'invalid' && result.message.length > 0).toBe(true);
  });

  it('answers invalid for an id in the path that is not a UUID, before anything is checked', async () => {
    signedInAs('admin');

    expect(await deleteTaskAction('not-a-task')).toEqual({ kind: 'invalid', message: BAD_ID });
  });

  it('answers invalid when the column to move to is not in the camp', async () => {
    const { board, todo } = await seedBoard();
    signedInAs('staff');
    const created = await createTaskAction(board.id, { columnId: todo.id, title: 'Fix the gate' });
    if (created.kind !== 'ok') {
      throw new Error('unreachable');
    }

    expect(await moveTaskAction(created.value.id, { columnId: randomUUID(), expectedVersion: 1 })).toMatchObject({
      kind: 'invalid',
    });
  });

  it('deletes a column after moving its tasks', async () => {
    const { board, todo } = await seedBoard();
    signedInAs('admin');
    const review = await createColumnAction(board.id, { name: 'Review', kind: 'active' });
    if (review.kind !== 'ok') {
      throw new Error('unreachable');
    }

    expect(await deleteColumnAction(review.value.id, { expectedVersion: 1, moveToColumnId: todo.id })).toEqual({
      kind: 'ok',
      value: undefined,
    });
    expect(await updateColumnAction(review.value.id, { expectedVersion: 1, name: 'Gone' })).toMatchObject({
      kind: 'invalid',
    });
  });

  it('a stale column save comes back as a conflict with the stored column, and nothing is written', async () => {
    const { board, todo } = await seedBoard();
    signedInAs('admin');

    expect(await updateColumnAction(todo.id, { expectedVersion: 1, name: 'Doing' })).toMatchObject({
      kind: 'ok',
      value: { name: 'Doing', version: 2 },
    });
    expect(await updateColumnAction(todo.id, { expectedVersion: 1, name: 'Stale' })).toEqual({
      kind: 'conflict',
      currentVersion: 2,
      column: { id: todo.id, name: 'Doing', kind: 'open', version: 2 },
    });
    expect(await moveColumnAction(todo.id, { expectedVersion: 1, beforeColumnId: null })).toMatchObject({
      kind: 'conflict',
      currentVersion: 2,
    });
    expect(
      await deleteColumnAction(todo.id, { expectedVersion: 1, moveToColumnId: board.columns[0].id }),
    ).toMatchObject({ kind: 'conflict', currentVersion: 2 });
  });

  it('a stale board save or delete comes back as a conflict with the stored board', async () => {
    const { board } = await seedBoard();
    signedInAs('admin');

    expect(await updateBoardAction(board.id, { expectedVersion: 1, name: 'Summer 2027 final' })).toMatchObject({
      kind: 'ok',
      value: { name: 'Summer 2027 final', version: 2 },
    });
    expect(await deleteBoardAction(board.id, { expectedVersion: 1 })).toMatchObject({
      kind: 'conflict',
      currentVersion: 2,
      board: { id: board.id, name: 'Summer 2027 final' },
    });
    expect(await deleteBoardAction(board.id, { expectedVersion: 2 })).toEqual({ kind: 'ok', value: undefined });
  });

  it('a deleted task is restored by its id, and a deleted column by its id', async () => {
    const { board, todo } = await seedBoard();
    signedInAs('admin');
    const created = await createTaskAction(board.id, { columnId: todo.id, title: 'Restore me' });
    if (created.kind !== 'ok') {
      throw new Error('unreachable');
    }

    expect(await deleteTaskAction(created.value.id)).toEqual({ kind: 'ok', value: undefined });
    expect(await restoreTaskAction(created.value.id)).toMatchObject({ kind: 'ok', value: { title: 'Restore me' } });

    const review = await createColumnAction(board.id, { name: 'Review', kind: 'active' });
    if (review.kind !== 'ok') {
      throw new Error('unreachable');
    }
    expect(await deleteColumnAction(review.value.id, { expectedVersion: 1, moveToColumnId: todo.id })).toEqual({
      kind: 'ok',
      value: undefined,
    });
    expect(await restoreColumnAction(review.value.id)).toMatchObject({ kind: 'ok', value: { name: 'Review' } });
  });
});

describe('staff board actions: refused permission', () => {
  it('a viewer gets the refusal shape for creating a board, and nothing is stored', async () => {
    signedInAs('viewer');

    expect(await createBoardAction({ name: 'Summer 2027', description: '' })).toEqual({
      kind: 'forbidden',
      message: FORBIDDEN_MESSAGE,
    });
    signedInAs('admin');
    expect(await loadBoards()).toEqual({ ok: true, value: [] });
  });

  it('a viewer cannot create, move, edit, comment on or delete a task', async () => {
    const { board, todo } = await seedBoard();
    signedInAs('staff');
    const created = await createTaskAction(board.id, { columnId: todo.id, title: 'Plan the trip' });
    if (created.kind !== 'ok') {
      throw new Error('unreachable');
    }
    const taskId = created.value.id;

    signedInAs('viewer');
    const refusal = { kind: 'forbidden', message: FORBIDDEN_MESSAGE };
    expect(await createTaskAction(board.id, { columnId: todo.id, title: 'Nope' })).toEqual(refusal);
    expect(await moveTaskAction(taskId, { columnId: todo.id, expectedVersion: 1 })).toEqual(refusal);
    expect(await updateTaskAction(taskId, { expectedVersion: 1, title: 'Nope' })).toEqual(refusal);
    expect(await addCommentAction(taskId, { body: 'Nope' })).toEqual(refusal);
    expect(await deleteTaskAction(taskId)).toEqual(refusal);
  });

  it('a viewer editing a task gets the same forbidden shape as the other refusals', async () => {
    const { board, todo } = await seedBoard();
    signedInAs('staff');
    const created = await createTaskAction(board.id, { columnId: todo.id, title: 'Plan the trip' });
    if (created.kind !== 'ok') {
      throw new Error('unreachable');
    }

    signedInAs('viewer');
    expect(await updateTaskAction(created.value.id, { expectedVersion: 1, title: 'Changed' })).toEqual({
      kind: 'forbidden',
      message: FORBIDDEN_MESSAGE,
    });
  });

  it('answers forbidden with the choose-a-camp message when there is no camp', async () => {
    h.actor = null;

    expect(await createBoardAction({ name: 'Summer 2027', description: '' })).toEqual({
      kind: 'forbidden',
      message: NO_CAMP,
    });
  });
});

describe('staff board actions: versions and the change marker', () => {
  it('answers a stale task update with a conflict that carries the current task, and changes nothing', async () => {
    const { board, todo } = await seedBoard();
    signedInAs('staff');
    const created = await createTaskAction(board.id, { columnId: todo.id, title: 'Book the bus' });
    if (created.kind !== 'ok') {
      throw new Error('unreachable');
    }
    await updateTaskAction(created.value.id, { expectedVersion: 1, title: 'Book the coach' });

    const stale = await updateTaskAction(created.value.id, { expectedVersion: 1, title: 'Book the minibus' });

    expect(stale).toMatchObject({
      kind: 'conflict',
      currentVersion: 2,
      task: { id: created.value.id, title: 'Book the coach', version: 2 },
    });
  });

  it('answers a stale move with a conflict, and the move is not saved', async () => {
    const { board, todo } = await seedBoard();
    signedInAs('staff');
    const created = await createTaskAction(board.id, { columnId: todo.id, title: 'Fix the gate' });
    if (created.kind !== 'ok') {
      throw new Error('unreachable');
    }
    const loaded = await loadBoard(board.id);
    if (!loaded.ok) {
      throw new Error('the board did not load');
    }
    const done = loaded.value.board.columns.find(c => c.name === 'Done');
    if (!done) {
      throw new Error('no Done column');
    }
    await updateTaskAction(created.value.id, { expectedVersion: 1, title: 'Fix the side gate' });

    expect(await moveTaskAction(created.value.id, { columnId: done.id, expectedVersion: 1 })).toMatchObject({
      kind: 'conflict',
      currentVersion: 2,
      task: { columnId: todo.id },
    });
  });

  it('loads the board change marker, which moves with each change and stays put when nothing changes', async () => {
    const { board, todo } = await seedBoard();
    // Joining the project writes an activity line of its own, so the test reads the marker as it stands rather than a fixed count.
    signedInAs('viewer');
    signedInAs('staff');
    const start = (await loadBoardChanges(board.id)) as { ok: true; value: { revision: number } };
    expect(start).toMatchObject({ ok: true, value: { revision: expect.any(Number) as number } });
    const before = start.value.revision;

    await createTaskAction(board.id, { columnId: todo.id, title: 'Order lanyards' });
    expect(await loadBoardChanges(board.id)).toMatchObject({ ok: true, value: { revision: before + 1 } });
    expect(await loadBoardChanges(board.id)).toMatchObject({ ok: true, value: { revision: before + 1 } });
  });
});
