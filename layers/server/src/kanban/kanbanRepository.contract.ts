import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@buxa/domain';
import type { Board, Column, Task, TaskCreateInput } from '@buxa/contracts';
import type { KanbanRepository } from './KanbanRepository';
import {
  BoardNotFoundError,
  ColumnNotFoundError,
  KanbanValidationError,
  SubtaskNotFoundError,
  TaskNotFoundError,
} from './errors';

/** What a contract run needs from an adapter: its repository, two owners in two camps, and a second member of the first camp. */
export interface KanbanFixture {
  repo: KanbanRepository;
  /** An owner of camp A. */
  actor: Actor;
  /** An owner of camp B. Not a member of camp A. */
  otherActor: Actor;
  /** A member of camp A (a staff login) who can be assigned a task. */
  memberId: string;
  close(): Promise<void>;
}

const taskInput = (columnId: string, over: Partial<TaskCreateInput> = {}): TaskCreateInput => ({
  columnId,
  title: 'Book the bus',
  description: '',
  priority: 'medium',
  assigneeId: null,
  start: null,
  due: null,
  ...over,
});

/**
 * One contract for every KanbanRepository adapter. The in-memory adapter and the Postgres adapter both run these tests, so a rule that
 * holds in one holds in the other: the default columns, where a task lands, the done rule, the activity lines and the refusals.
 */
export function kanbanRepositoryContract(factory: () => Promise<KanbanFixture>): void {
  describe('KanbanRepository contract', () => {
    let fx: KanbanFixture;
    beforeEach(async () => {
      fx = await factory();
    });
    afterEach(async () => {
      await fx.close();
    });

    const newBoard = (name = 'Summer 2027 Registration') =>
      fx.repo.createBoard(fx.actor, { name, description: '', deadline: null });
    const columnNamed = (board: Board, name: string): Column => {
      const column = board.columns.find(c => c.name === name);
      if (!column) {
        throw new Error(`no column ${name}`);
      }

      return column;
    };
    const tasksOf = async (board: Board): Promise<Task[]> =>
      fx.repo.listTasks(fx.actor.userId, fx.actor.orgId, board.id);
    /** The verbs of a board's activity, oldest first, without the line that created the board (every test has it). */
    const activityVerbs = async (board: Board): Promise<string[]> =>
      (await fx.repo.listActivity(fx.actor.userId, fx.actor.orgId, board.id))
        .map(a => a.verb)
        .filter(verb => verb !== 'created board')
        .reverse();

    it('creates a board with the five default columns in order', async () => {
      const board = await newBoard();

      expect(board.columns.map(c => [c.name, c.kind])).toEqual([
        ['Backlog', 'open'],
        ['To Do', 'open'],
        ['In Progress', 'active'],
        ['In Review', 'active'],
        ['Done', 'done'],
      ]);
      expect(await fx.repo.listBoards(fx.actor.userId, fx.actor.orgId)).toEqual([board]);
    });

    it('hides a camp’s boards from a user who is not a member of it, in both directions', async () => {
      await newBoard();
      expect(await fx.repo.listBoards(fx.otherActor.userId, fx.actor.orgId)).toEqual([]);
      expect(await fx.repo.listBoards(fx.actor.userId, fx.otherActor.orgId)).toEqual([]);
    });

    it('appends a column at the end of the board', async () => {
      const board = await newBoard();
      const column = await fx.repo.createColumn(fx.actor, board.id, { name: 'Waiting', kind: 'active' });

      const after = (await fx.repo.listBoards(fx.actor.userId, fx.actor.orgId))[0];
      expect(after.columns.at(-1)).toEqual(column);
      expect(after.columns).toHaveLength(6);
    });

    it('renames a column and changes its kind, re-applying the done rule to its tasks', async () => {
      const board = await newBoard();
      const active = columnNamed(board, 'In Progress');
      const created = await fx.repo.createTask(fx.actor, board.id, taskInput(active.id));
      expect(created.completedAt).toBeNull();

      const renamed = await fx.repo.updateColumn(fx.actor, active.id, { name: 'Doing' });
      expect(renamed).toMatchObject({ name: 'Doing', kind: 'active' });

      await fx.repo.updateColumn(fx.actor, active.id, { kind: 'done' });
      const [task] = await tasksOf(board);
      expect(task.completedAt).not.toBeNull();

      await fx.repo.updateColumn(fx.actor, active.id, { kind: 'open' });
      expect((await tasksOf(board))[0].completedAt).toBeNull();
    });

    it('deletes a column after moving its tasks to another column, in their order', async () => {
      const board = await newBoard();
      const backlog = columnNamed(board, 'Backlog');
      const todo = columnNamed(board, 'To Do');
      const first = await fx.repo.createTask(fx.actor, board.id, taskInput(backlog.id, { title: 'First' }));
      const second = await fx.repo.createTask(fx.actor, board.id, taskInput(backlog.id, { title: 'Second' }));

      await fx.repo.deleteColumn(fx.actor, backlog.id, todo.id);

      const after = (await fx.repo.listBoards(fx.actor.userId, fx.actor.orgId))[0];
      expect(after.columns.map(c => c.id)).not.toContain(backlog.id);
      expect((await tasksOf(after)).map(t => [t.id, t.columnId])).toEqual([
        [first.id, todo.id],
        [second.id, todo.id],
      ]);
    });

    it('refuses to move a column’s tasks into the same column', async () => {
      const board = await newBoard();
      const backlog = columnNamed(board, 'Backlog');
      await expect(fx.repo.deleteColumn(fx.actor, backlog.id, backlog.id)).rejects.toBeInstanceOf(
        KanbanValidationError,
      );
    });

    it('refuses a column of another board as the move target', async () => {
      const board = await newBoard('One');
      const other = await newBoard('Two');
      await expect(
        fx.repo.deleteColumn(fx.actor, columnNamed(board, 'Backlog').id, columnNamed(other, 'To Do').id),
      ).rejects.toBeInstanceOf(ColumnNotFoundError);
    });

    it('puts a new task at the end of its column, and sets completedAt only in a done column', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const done = columnNamed(board, 'Done');
      const a = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'A' }));
      const b = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'B' }));
      const finished = await fx.repo.createTask(fx.actor, board.id, taskInput(done.id, { title: 'C' }));

      expect((await tasksOf(board)).map(t => t.id)).toEqual([a.id, b.id, finished.id]);
      expect(a.completedAt).toBeNull();
      expect(finished.completedAt).not.toBeNull();
      expect(a.createdBy).toBe(fx.actor.userId);
    });

    it('refuses a task in a column of another board', async () => {
      const board = await newBoard('One');
      const other = await newBoard('Two');
      await expect(
        fx.repo.createTask(fx.actor, board.id, taskInput(columnNamed(other, 'Backlog').id)),
      ).rejects.toBeInstanceOf(ColumnNotFoundError);
    });

    it('refuses a task on a board that does not exist', async () => {
      const board = await newBoard();
      await expect(
        fx.repo.createTask(
          fx.actor,
          '00000000-0000-4000-8000-000000000000',
          taskInput(columnNamed(board, 'Backlog').id),
        ),
      ).rejects.toBeInstanceOf(BoardNotFoundError);
    });

    it('moves a task into Done (completedAt set) and back out (completedAt cleared)', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id));

      const done = await fx.repo.updateTask(fx.actor, task.id, { columnId: columnNamed(board, 'Done').id });
      expect(done.completedAt).not.toBeNull();

      const back = await fx.repo.updateTask(fx.actor, task.id, { columnId: todo.id });
      expect(back.completedAt).toBeNull();
    });

    it('places a task before another task with beforeTaskId, and at the end with null', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const a = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'A' }));
      const b = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'B' }));
      const c = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'C' }));

      await fx.repo.updateTask(fx.actor, c.id, { beforeTaskId: a.id });
      expect((await tasksOf(board)).map(t => t.id)).toEqual([c.id, a.id, b.id]);

      await fx.repo.updateTask(fx.actor, c.id, { beforeTaskId: null });
      expect((await tasksOf(board)).map(t => t.id)).toEqual([a.id, b.id, c.id]);
    });

    it('moves a task to another column before a named task of that column', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const active = columnNamed(board, 'In Progress');
      const x = await fx.repo.createTask(fx.actor, board.id, taskInput(active.id, { title: 'X' }));
      const a = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'A' }));
      const b = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'B' }));

      await fx.repo.updateTask(fx.actor, x.id, { columnId: todo.id, beforeTaskId: b.id });
      expect((await tasksOf(board)).filter(t => t.columnId === todo.id).map(t => t.id)).toEqual([a.id, x.id, b.id]);
    });

    it('edits fields and writes one activity line per field that changed', async () => {
      const board = await newBoard();
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(columnNamed(board, 'To Do').id));

      const edited = await fx.repo.updateTask(fx.actor, task.id, {
        title: 'Book the coach',
        priority: 'high',
        start: '2027-07-01',
        due: '2027-07-05',
      });

      expect(edited).toMatchObject({
        title: 'Book the coach',
        priority: 'high',
        start: '2027-07-01',
        due: '2027-07-05',
      });
      expect(await activityVerbs(board)).toEqual(['created', 'renamed', 'set the priority of', 'changed the dates of']);
    });

    it('writes nothing when an update changes no value', async () => {
      const board = await newBoard();
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(columnNamed(board, 'To Do').id));
      await fx.repo.updateTask(fx.actor, task.id, { title: 'Book the bus' });

      expect(await activityVerbs(board)).toEqual(['created']);
    });

    it('refuses a due date before the start date, and leaves the task as it was', async () => {
      const board = await newBoard();
      const task = await fx.repo.createTask(
        fx.actor,
        board.id,
        taskInput(columnNamed(board, 'To Do').id, { start: '2027-07-10' }),
      );

      await expect(fx.repo.updateTask(fx.actor, task.id, { due: '2027-07-01' })).rejects.toBeInstanceOf(
        KanbanValidationError,
      );
      expect((await tasksOf(board))[0].due).toBeNull();
    });

    it('refuses an update of a task that does not exist', async () => {
      await newBoard();
      await expect(
        fx.repo.updateTask(fx.actor, '00000000-0000-4000-8000-000000000000', { title: 'Nope' }),
      ).rejects.toBeInstanceOf(TaskNotFoundError);
    });

    it('assigns a task to a camp member, and refuses someone outside the camp', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { assigneeId: fx.memberId }));
      expect(task.assigneeId).toBe(fx.memberId);

      await expect(fx.repo.updateTask(fx.actor, task.id, { assigneeId: fx.otherActor.userId })).rejects.toBeInstanceOf(
        KanbanValidationError,
      );
    });

    it('deletes a task with its subtasks and comments, and keeps its activity lines with the title', async () => {
      const board = await newBoard();
      const task = await fx.repo.createTask(
        fx.actor,
        board.id,
        taskInput(columnNamed(board, 'To Do').id, { title: 'Gone soon' }),
      );
      await fx.repo.addComment(fx.actor, task.id, { body: 'First' });
      await fx.repo.addSubtask(fx.actor, task.id, { title: 'Step' });

      await fx.repo.deleteTask(fx.actor, task.id);

      expect(await tasksOf(board)).toEqual([]);
      const lines = await fx.repo.listActivity(fx.actor.userId, fx.actor.orgId, board.id);
      expect(lines[0]).toMatchObject({ verb: 'deleted', taskId: null, taskTitle: 'Gone soon' });
    });

    it('adds a comment to a task and logs that it was commented on', async () => {
      const board = await newBoard();
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(columnNamed(board, 'To Do').id));

      const comment = await fx.repo.addComment(fx.actor, task.id, { body: 'Confirmed with the operator' });

      expect(comment).toMatchObject({ authorId: fx.actor.userId, body: 'Confirmed with the operator' });
      expect((await tasksOf(board))[0].comments).toEqual([comment]);
      expect(await activityVerbs(board)).toEqual(['created', 'commented on']);
    });

    it('adds a subtask, then toggles it both ways, logging each change', async () => {
      const board = await newBoard();
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(columnNamed(board, 'To Do').id));
      const subtask = await fx.repo.addSubtask(fx.actor, task.id, { title: 'Ring the operator' });
      expect(subtask).toEqual({ id: subtask.id, title: 'Ring the operator', done: false });

      expect((await fx.repo.toggleSubtask(fx.actor, task.id, subtask.id)).done).toBe(true);
      expect((await fx.repo.toggleSubtask(fx.actor, task.id, subtask.id)).done).toBe(false);
      expect(await activityVerbs(board)).toEqual([
        'created',
        'added a subtask to',
        'checked off a subtask on',
        'unchecked a subtask on',
      ]);
    });

    it('refuses to toggle a subtask that is not on the task', async () => {
      const board = await newBoard();
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(columnNamed(board, 'To Do').id));

      await expect(
        fx.repo.toggleSubtask(fx.actor, task.id, '00000000-0000-4000-8000-000000000000'),
      ).rejects.toBeInstanceOf(SubtaskNotFoundError);
    });

    it('lists the activity of a board newest first, and nothing of another board', async () => {
      const board = await newBoard('One');
      const other = await newBoard('Two');
      await fx.repo.createTask(fx.actor, other.id, taskInput(columnNamed(other, 'To Do').id));
      await fx.repo.createTask(fx.actor, board.id, taskInput(columnNamed(board, 'To Do').id, { title: 'Mine' }));

      const lines = await fx.repo.listActivity(fx.actor.userId, fx.actor.orgId, board.id);
      expect(lines.map(l => l.boardId)).toEqual([board.id, board.id]);
      expect(lines[0]).toMatchObject({ verb: 'created', taskTitle: 'Mine' });
    });
  });
}
