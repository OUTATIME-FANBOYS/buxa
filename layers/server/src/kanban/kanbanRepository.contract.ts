import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@buxa/domain';
import type { Board, Column, Task, TaskCreateInput } from '@buxa/contracts';
import type { KanbanRepository } from './KanbanRepository';
import {
  BoardNotFoundError,
  BoardVersionConflictError,
  ColumnNotFoundError,
  ColumnVersionConflictError,
  KanbanValidationError,
  SubtaskNotFoundError,
  TaskNotFoundError,
  TaskVersionConflictError,
} from './errors';

/** What a contract run needs from an adapter: its repository, two owners in two camps, and a second member of the first camp. */
export interface KanbanFixture {
  repo: KanbanRepository;
  /** An owner of camp A. */
  actor: Actor;
  /** An owner of camp B. Not a member of camp A. */
  otherActor: Actor;
  /** A member of camp A (a staff login) who can be assigned a task, and who is on no project unless a test adds them. */
  memberId: string;
  /** The staff login of camp A (the same person as memberId). Sees a project only as a member. */
  staff: Actor;
  /** An admin of camp A. Sees every project in the camp. */
  admin: Actor;
  /** A viewer of camp A. Sees a project only as a member. */
  viewer: Actor;
  /** A second owner of camp A. An owner sees and writes to every project, as an admin does. */
  secondOwner: Actor;
  /** A camper of camp A (a person, not a login), named "Mia Park", for camper mentions. */
  camperId: string;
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

    it('lists only the people of the caller’s own camp, by name', async () => {
      const people = await fx.repo.listCampPeople(fx.actor.userId, fx.actor.orgId);
      const ids = people.map(p => p.id);
      expect(ids).toContain(fx.memberId);
      expect(ids).toContain(fx.actor.userId);
      expect(ids).not.toContain(fx.otherActor.userId);
      expect(await fx.repo.listCampPeople(fx.otherActor.userId, fx.actor.orgId)).toEqual([]);
    });

    it('can list only the caller and the people named on a project', async () => {
      const before = await fx.repo.listCampPeople(fx.actor.userId, fx.actor.orgId, true);
      expect(before.map(p => p.id)).not.toContain(fx.memberId);

      const board = await newBoard();
      await fx.repo.createTask(fx.actor, board.id, {
        ...taskInput(columnNamed(board, 'To Do').id),
        assigneeId: fx.memberId,
      });
      const after = await fx.repo.listCampPeople(fx.actor.userId, fx.actor.orgId, true);
      expect(after.map(p => p.id)).toContain(fx.memberId);
    });

    it('lists a camper mention with the camper’s name, once, and removes it on request', async () => {
      const board = await newBoard();
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(columnNamed(board, 'To Do').id));

      await fx.repo.addTaskChildMention(fx.actor, task.id, fx.camperId);
      await fx.repo.addTaskChildMention(fx.actor, task.id, fx.camperId);

      expect(await fx.repo.listTaskChildMentions(fx.actor.userId, fx.actor.orgId, board.id)).toEqual([
        { taskId: task.id, personId: fx.camperId, name: 'Mia Park' },
      ]);

      await fx.repo.removeTaskChildMention(fx.actor, task.id, fx.camperId);
      expect(await fx.repo.listTaskChildMentions(fx.actor.userId, fx.actor.orgId, board.id)).toEqual([]);
    });

    it('shows a camper mention to no one outside the camp', async () => {
      const board = await newBoard();
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(columnNamed(board, 'To Do').id));
      await fx.repo.addTaskChildMention(fx.actor, task.id, fx.camperId);

      expect(await fx.repo.listTaskChildMentions(fx.otherActor.userId, fx.actor.orgId, board.id)).toEqual([]);
      expect(await fx.repo.listTaskChildMentions(fx.otherActor.userId, fx.otherActor.orgId, board.id)).toEqual([]);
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

      const renamed = await fx.repo.updateColumn(fx.actor, active.id, { expectedVersion: 1, name: 'Doing' });
      expect(renamed).toMatchObject({ name: 'Doing', kind: 'active', version: 2 });

      await fx.repo.updateColumn(fx.actor, active.id, { expectedVersion: 2, kind: 'done' });
      const [task] = await tasksOf(board);
      expect(task.completedAt).not.toBeNull();

      await fx.repo.updateColumn(fx.actor, active.id, { expectedVersion: 3, kind: 'open' });
      expect((await tasksOf(board))[0].completedAt).toBeNull();
    });

    it('deletes a column after moving its tasks to another column, in their order', async () => {
      const board = await newBoard();
      const backlog = columnNamed(board, 'Backlog');
      const todo = columnNamed(board, 'To Do');
      const first = await fx.repo.createTask(fx.actor, board.id, taskInput(backlog.id, { title: 'First' }));
      const second = await fx.repo.createTask(fx.actor, board.id, taskInput(backlog.id, { title: 'Second' }));

      await fx.repo.deleteColumn(fx.actor, backlog.id, { expectedVersion: 1, moveToColumnId: todo.id });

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
      await expect(
        fx.repo.deleteColumn(fx.actor, backlog.id, { expectedVersion: 1, moveToColumnId: backlog.id }),
      ).rejects.toBeInstanceOf(KanbanValidationError);
    });

    it('refuses a column of another board as the move target', async () => {
      const board = await newBoard('One');
      const other = await newBoard('Two');
      await expect(
        fx.repo.deleteColumn(fx.actor, columnNamed(board, 'Backlog').id, {
          expectedVersion: 1,
          moveToColumnId: columnNamed(other, 'To Do').id,
        }),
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

      const done = await fx.repo.updateTask(fx.actor, task.id, {
        expectedVersion: task.version,
        columnId: columnNamed(board, 'Done').id,
      });
      expect(done.completedAt).not.toBeNull();

      const back = await fx.repo.updateTask(fx.actor, task.id, { expectedVersion: done.version, columnId: todo.id });
      expect(back.completedAt).toBeNull();
    });

    it('places a task before another task with beforeTaskId, and at the end with null', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const a = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'A' }));
      const b = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'B' }));
      const c = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'C' }));

      const moved = await fx.repo.updateTask(fx.actor, c.id, { expectedVersion: c.version, beforeTaskId: a.id });
      expect((await tasksOf(board)).map(t => t.id)).toEqual([c.id, a.id, b.id]);

      await fx.repo.updateTask(fx.actor, c.id, { expectedVersion: moved.version, beforeTaskId: null });
      expect((await tasksOf(board)).map(t => t.id)).toEqual([a.id, b.id, c.id]);
    });

    it('moves a task to another column before a named task of that column', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const active = columnNamed(board, 'In Progress');
      const x = await fx.repo.createTask(fx.actor, board.id, taskInput(active.id, { title: 'X' }));
      const a = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'A' }));
      const b = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'B' }));

      await fx.repo.updateTask(fx.actor, x.id, { expectedVersion: x.version, columnId: todo.id, beforeTaskId: b.id });
      expect((await tasksOf(board)).filter(t => t.columnId === todo.id).map(t => t.id)).toEqual([a.id, x.id, b.id]);
    });

    it('edits fields and writes one activity line per field that changed', async () => {
      const board = await newBoard();
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(columnNamed(board, 'To Do').id));

      const edited = await fx.repo.updateTask(fx.actor, task.id, {
        expectedVersion: task.version,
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
      await fx.repo.updateTask(fx.actor, task.id, { expectedVersion: task.version, title: 'Book the bus' });

      expect(await activityVerbs(board)).toEqual(['created']);
    });

    it('refuses a due date before the start date, and leaves the task as it was', async () => {
      const board = await newBoard();
      const task = await fx.repo.createTask(
        fx.actor,
        board.id,
        taskInput(columnNamed(board, 'To Do').id, { start: '2027-07-10' }),
      );

      await expect(
        fx.repo.updateTask(fx.actor, task.id, { expectedVersion: task.version, due: '2027-07-01' }),
      ).rejects.toBeInstanceOf(KanbanValidationError);
      expect((await tasksOf(board))[0].due).toBeNull();
    });

    it('refuses an update of a task that does not exist', async () => {
      await newBoard();
      await expect(
        fx.repo.updateTask(fx.actor, '00000000-0000-4000-8000-000000000000', { expectedVersion: 1, title: 'Nope' }),
      ).rejects.toBeInstanceOf(TaskNotFoundError);
    });

    it('assigns a task to a camp member, and refuses someone outside the camp', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { assigneeId: fx.memberId }));
      expect(task.assigneeId).toBe(fx.memberId);

      await expect(
        fx.repo.updateTask(fx.actor, task.id, { expectedVersion: task.version, assigneeId: fx.otherActor.userId }),
      ).rejects.toBeInstanceOf(KanbanValidationError);
    });

    it('soft-deletes a task off the board, and its activity line keeps the task id and title', async () => {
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
      expect(lines[0]).toMatchObject({ verb: 'deleted', taskId: task.id, taskTitle: 'Gone soon' });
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

    /* ---------- versions and conflicts ---------- */

    /** The error a refused update throws, or null when it did not throw. */
    const refusalOf = (attempt: Promise<unknown>): Promise<unknown> =>
      attempt.then(
        () => null,
        (e: unknown) => e,
      );

    it('gives a new task version 1, and raises it by one with each saved update or move', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id));
      expect(task.version).toBe(1);

      const edited = await fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 1, title: 'Book the coach' });
      const moved = await fx.repo.updateTask(fx.actor, task.id, {
        expectedVersion: edited.version,
        columnId: columnNamed(board, 'In Progress').id,
      });

      expect([edited.version, moved.version]).toEqual([2, 3]);
      expect((await tasksOf(board))[0].version).toBe(3);
    });

    it('keeps the version when an update changes no value', async () => {
      const board = await newBoard();
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(columnNamed(board, 'To Do').id));

      const same = await fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 1, title: 'Book the bus' });

      expect(same.version).toBe(1);
    });

    it('refuses a stale update with a conflict that carries the current task, and writes nothing', async () => {
      const board = await newBoard();
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(columnNamed(board, 'To Do').id));
      await fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 1, title: 'Changed by a colleague' });
      const verbsBefore = await activityVerbs(board);

      const refused = await refusalOf(
        fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 1, title: 'My stale edit', priority: 'high' }),
      );

      expect(refused).toBeInstanceOf(TaskVersionConflictError);
      expect(refused).toMatchObject({
        currentVersion: 2,
        task: { id: task.id, title: 'Changed by a colleague', priority: 'medium', version: 2 },
      });
      expect(await tasksOf(board)).toMatchObject([{ title: 'Changed by a colleague', priority: 'medium', version: 2 }]);
      expect(await activityVerbs(board)).toEqual(verbsBefore);
    });

    it('refuses a move with a stale version, and leaves the task in its column', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const done = columnNamed(board, 'Done');
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id));
      await fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 1, title: 'Renamed first' });

      const refused = await refusalOf(fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 1, columnId: done.id }));

      expect(refused).toBeInstanceOf(TaskVersionConflictError);
      expect(await tasksOf(board)).toMatchObject([{ columnId: todo.id, completedAt: null, version: 2 }]);

      const moved = await fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 2, columnId: done.id });
      expect(moved).toMatchObject({ columnId: done.id, version: 3 });
    });

    /* ---------- positions ---------- */

    it('places two tasks dropped into the same gap one after the other, at distinct positions', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const backlog = columnNamed(board, 'Backlog');
      const a = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'A' }));
      const b = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'B' }));
      const x = await fx.repo.createTask(fx.actor, board.id, taskInput(backlog.id, { title: 'X' }));
      const y = await fx.repo.createTask(fx.actor, board.id, taskInput(backlog.id, { title: 'Y' }));

      // Both moves go into the gap before B. The second one must land after the first, not on its position.
      await fx.repo.updateTask(fx.actor, x.id, { expectedVersion: 1, columnId: todo.id, beforeTaskId: b.id });
      await fx.repo.updateTask(fx.actor, y.id, { expectedVersion: 1, columnId: todo.id, beforeTaskId: b.id });

      expect((await tasksOf(board)).filter(t => t.columnId === todo.id).map(t => t.id)).toEqual([
        a.id,
        x.id,
        y.id,
        b.id,
      ]);
    });

    it('keeps the order when many tasks land in one gap, renumbering the column once the gap is too small', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const backlog = columnNamed(board, 'Backlog');
      const first = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'First' }));
      const last = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'Last' }));

      // Each task lands just before `last`, halving the same gap. After about twenty halvings the gap is below the minimum, so the
      // column is renumbered in place. The order must hold through that.
      const landed: string[] = [];
      for (let i = 0; i < 40; i++) {
        const task = await fx.repo.createTask(fx.actor, board.id, taskInput(backlog.id, { title: `T${i}` }));
        await fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 1, columnId: todo.id, beforeTaskId: last.id });
        landed.push(task.id);
      }

      expect((await tasksOf(board)).filter(t => t.columnId === todo.id).map(t => t.id)).toEqual([
        first.id,
        ...landed,
        last.id,
      ]);
    }, 30_000);

    /* ---------- column and board versions ---------- */

    it('refuses a stale column rename, move or delete with the stored column, and writes nothing', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const done = columnNamed(board, 'Done');
      await fx.repo.updateColumn(fx.actor, todo.id, { expectedVersion: 1, name: 'Next' });

      const renameRefusal = await refusalOf(
        fx.repo.updateColumn(fx.actor, todo.id, { expectedVersion: 1, name: 'Stale' }),
      );
      expect(renameRefusal).toBeInstanceOf(ColumnVersionConflictError);
      expect(renameRefusal).toMatchObject({ currentVersion: 2, column: { id: todo.id, name: 'Next', version: 2 } });

      const moveRefusal = await refusalOf(
        fx.repo.moveColumn(fx.actor, todo.id, { expectedVersion: 1, beforeColumnId: done.id }),
      );
      expect(moveRefusal).toBeInstanceOf(ColumnVersionConflictError);

      const deleteRefusal = await refusalOf(
        fx.repo.deleteColumn(fx.actor, todo.id, { expectedVersion: 1, moveToColumnId: done.id }),
      );
      expect(deleteRefusal).toBeInstanceOf(ColumnVersionConflictError);

      const after = (await fx.repo.listBoards(fx.actor.userId, fx.actor.orgId))[0];
      expect(after.columns).toEqual(
        board.columns.map(c => (c.id === todo.id ? { ...c, name: 'Next', version: 2 } : c)),
      );
    });

    it('moves a column before another, renumbering the board, and leaves a move to where it is a no-op', async () => {
      const board = await newBoard();
      const backlog = columnNamed(board, 'Backlog');
      const done = columnNamed(board, 'Done');

      const moved = await fx.repo.moveColumn(fx.actor, done.id, { expectedVersion: 1, beforeColumnId: backlog.id });
      expect(moved).toEqual({ ...done, version: 2 });
      const after = (await fx.repo.listBoards(fx.actor.userId, fx.actor.orgId))[0];
      expect(after.columns.map(c => c.name)).toEqual(['Done', 'Backlog', 'To Do', 'In Progress', 'In Review']);
      expect(after.columns.find(c => c.id === backlog.id)?.version).toBe(1);

      const same = await fx.repo.moveColumn(fx.actor, done.id, { expectedVersion: 2, beforeColumnId: backlog.id });
      expect(same.version).toBe(2);
      await expect(
        fx.repo.moveColumn(fx.actor, done.id, { expectedVersion: 2, beforeColumnId: done.id }),
      ).rejects.toBeInstanceOf(KanbanValidationError);
    });

    it('renames a board and refuses a stale rename or delete, which writes nothing', async () => {
      const board = await newBoard('Summer');
      const renamed = await fx.repo.updateBoard(fx.actor, board.id, { expectedVersion: 1, name: 'Summer 2027' });
      expect(renamed).toMatchObject({ name: 'Summer 2027', version: 2 });

      const renameRefusal = await refusalOf(
        fx.repo.updateBoard(fx.actor, board.id, { expectedVersion: 1, name: 'Stale' }),
      );
      expect(renameRefusal).toBeInstanceOf(BoardVersionConflictError);
      expect(renameRefusal).toMatchObject({ currentVersion: 2, board: { name: 'Summer 2027', version: 2 } });

      const deleteRefusal = await refusalOf(fx.repo.deleteBoard(fx.actor, board.id, { expectedVersion: 1 }));
      expect(deleteRefusal).toBeInstanceOf(BoardVersionConflictError);
      expect((await fx.repo.listBoards(fx.actor.userId, fx.actor.orgId)).map(b => b.name)).toEqual(['Summer 2027']);

      await fx.repo.deleteBoard(fx.actor, board.id, { expectedVersion: 2 });
      expect(await fx.repo.listBoards(fx.actor.userId, fx.actor.orgId)).toEqual([]);
    });

    /* ---------- soft delete and restore ---------- */

    it('soft-deletes a task off the board, and restoring it puts it back at the end of its column', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const a = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'A' }));
      const b = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id, { title: 'B' }));
      await fx.repo.addComment(fx.actor, a.id, { body: 'kept' });

      await fx.repo.deleteTask(fx.actor, a.id);
      expect((await tasksOf(board)).map(t => t.id)).toEqual([b.id]);
      await expect(fx.repo.updateTask(fx.actor, a.id, { expectedVersion: 2, title: 'Edit' })).rejects.toBeInstanceOf(
        TaskNotFoundError,
      );
      await expect(fx.repo.restoreTask(fx.actor, b.id)).rejects.toBeInstanceOf(TaskNotFoundError);

      const restored = await fx.repo.restoreTask(fx.actor, a.id);
      expect(restored).toMatchObject({ title: 'A', version: 3, comments: [expect.objectContaining({ body: 'kept' })] });
      expect((await tasksOf(board)).map(t => t.id)).toEqual([b.id, a.id]);
      expect(await activityVerbs(board)).toEqual(['created', 'created', 'commented on', 'deleted', 'restored task']);
    });

    it('soft-deletes a column, moving its tasks, and restores the column at the end of the board', async () => {
      const board = await newBoard();
      const backlog = columnNamed(board, 'Backlog');
      const todo = columnNamed(board, 'To Do');
      const a = await fx.repo.createTask(fx.actor, board.id, taskInput(backlog.id, { title: 'A' }));
      const b = await fx.repo.createTask(fx.actor, board.id, taskInput(backlog.id, { title: 'B' }));
      await fx.repo.deleteTask(fx.actor, b.id);

      await fx.repo.deleteColumn(fx.actor, backlog.id, { expectedVersion: 1, moveToColumnId: todo.id });
      const after = (await fx.repo.listBoards(fx.actor.userId, fx.actor.orgId))[0];
      expect(after.columns.map(c => c.id)).not.toContain(backlog.id);
      expect((await tasksOf(after)).map(t => [t.id, t.columnId])).toEqual([[a.id, todo.id]]);
      await expect(fx.repo.createTask(fx.actor, board.id, taskInput(backlog.id))).rejects.toBeInstanceOf(
        ColumnNotFoundError,
      );

      const restored = await fx.repo.restoreColumn(fx.actor, backlog.id);
      expect(restored).toMatchObject({ id: backlog.id, name: 'Backlog', version: 3 });
      const back = (await fx.repo.listBoards(fx.actor.userId, fx.actor.orgId))[0];
      expect(back.columns.at(-1)?.id).toBe(backlog.id);
      await expect(fx.repo.restoreColumn(fx.actor, todo.id)).rejects.toBeInstanceOf(ColumnNotFoundError);

      // The task deleted before the column was: it moved with the column, and it is restored into To Do.
      expect((await fx.repo.restoreTask(fx.actor, b.id)).columnId).toBe(todo.id);
      expect(await activityVerbs(board)).toEqual([
        'created',
        'created',
        'deleted',
        'deleted column',
        'restored column',
        'restored task',
      ]);
    });

    /* ---------- the board change marker ---------- */

    const markerOf = (board: Board) => fx.repo.boardChanges(fx.actor.userId, fx.actor.orgId, board.id);
    /** Activity times are ISO strings in one format, so a later time compares as a larger string. */
    const isAtOrAfter = (later: string | null, earlier: string | null): boolean =>
      later !== null && earlier !== null && later >= earlier;

    it('moves the board marker after a comment, a task move and a column change', async () => {
      const board = await newBoard();
      const start = await markerOf(board);
      expect(start.changedAt).not.toBeNull();

      const todo = columnNamed(board, 'To Do');
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id));
      const afterTask = await markerOf(board);
      expect(afterTask.revision).toBeGreaterThan(start.revision);

      await fx.repo.addComment(fx.actor, task.id, { body: 'Confirmed' });
      const afterComment = await markerOf(board);
      expect(afterComment.revision).toBeGreaterThan(afterTask.revision);
      expect(isAtOrAfter(afterComment.changedAt, afterTask.changedAt)).toBe(true);

      await fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 1, columnId: columnNamed(board, 'Done').id });
      const afterMove = await markerOf(board);
      expect(afterMove.revision).toBeGreaterThan(afterComment.revision);

      await fx.repo.updateColumn(fx.actor, todo.id, { expectedVersion: 1, name: 'Next up' });
      const afterColumn = await markerOf(board);
      expect(afterColumn.revision).toBeGreaterThan(afterMove.revision);
      expect(isAtOrAfter(afterColumn.changedAt, afterMove.changedAt)).toBe(true);
    });

    it('does not move the board marker when nothing is written', async () => {
      const board = await newBoard();
      const todo = columnNamed(board, 'To Do');
      const task = await fx.repo.createTask(fx.actor, board.id, taskInput(todo.id));
      const before = await markerOf(board);

      await fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 1, title: 'Book the bus' });
      await fx.repo.updateColumn(fx.actor, todo.id, { expectedVersion: 1, name: 'To Do' });
      await refusalOf(fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 99, title: 'Stale' }));
      await tasksOf(board);
      await fx.repo.listActivity(fx.actor.userId, fx.actor.orgId, board.id);

      expect(await markerOf(board)).toEqual(before);
    });

    it('keeps one board’s marker apart from another board’s changes, and reads nothing for a non-member', async () => {
      const board = await newBoard('One');
      const other = await newBoard('Two');
      const before = await markerOf(board);

      await fx.repo.createTask(fx.actor, other.id, taskInput(columnNamed(other, 'To Do').id));

      expect(await markerOf(board)).toEqual(before);
      expect(await fx.repo.boardChanges(fx.otherActor.userId, fx.actor.orgId, board.id)).toEqual({
        changedAt: null,
        revision: 0,
      });
    });

    describe('project membership', () => {
      const membersOf = (board: Board) => fx.repo.listProjectMembers(fx.actor.userId, fx.actor.orgId, board.id);
      const boardNamesFor = async (actor: Actor) =>
        (await fx.repo.listBoards(actor.userId, actor.orgId)).map(b => b.name);
      const refusedWith = (p: Promise<unknown>, message: RegExp) => expect(p).rejects.toThrow(message);

      it('starts a project with its creator and the people picked, creator first', async () => {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Staffed',
          description: '',
          deadline: null,
          memberIds: [fx.memberId],
        });

        const members = await membersOf(board);
        expect(members.map(m => [m.personId, m.role])).toEqual([
          [fx.actor.userId, 'creator'],
          [fx.memberId, 'member'],
        ]);
      });

      it('keeps a project private: a staff login who is not a member cannot read it', async () => {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Private',
          description: '',
          deadline: null,
          memberIds: [],
        });

        expect(await boardNamesFor(fx.staff)).not.toContain('Private');
        expect(await fx.repo.listTasks(fx.staff.userId, fx.staff.orgId, board.id)).toEqual([]);
        expect(await fx.repo.listProjectMembers(fx.staff.userId, fx.staff.orgId, board.id)).toEqual([]);
      });

      it('lets a member read the project, and takes the access back when the member is removed', async () => {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Shared',
          description: '',
          deadline: null,
          memberIds: [fx.memberId],
        });
        expect(await boardNamesFor(fx.staff)).toContain('Shared');

        await fx.repo.removeProjectMember(fx.actor, board.id, fx.memberId);

        expect(await boardNamesFor(fx.staff)).not.toContain('Shared');
        expect(await fx.repo.listTasks(fx.staff.userId, fx.staff.orgId, board.id)).toEqual([]);
      });

      it('lets an admin see every project, whether or not they are a member', async () => {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Hidden from staff',
          description: '',
          deadline: null,
          memberIds: [],
        });

        expect(await boardNamesFor(fx.admin)).toContain('Hidden from staff');
        expect(await fx.repo.listTasks(fx.admin.userId, fx.admin.orgId, board.id)).toEqual([]);
      });

      it('adds a member once: a second add of the same person is refused', async () => {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Adding',
          description: '',
          deadline: null,
          memberIds: [],
        });

        const added = await fx.repo.addProjectMember(fx.actor, board.id, fx.memberId);
        expect(added).toMatchObject({ personId: fx.memberId, role: 'member' });
        expect(await boardNamesFor(fx.staff)).toContain('Adding');
        await refusedWith(fx.repo.addProjectMember(fx.actor, board.id, fx.memberId), /already on this project/);
      });

      it('never removes the creator, and never the last member', async () => {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Keep the creator',
          description: '',
          deadline: null,
          memberIds: [],
        });

        await refusedWith(fx.repo.removeProjectMember(fx.actor, board.id, fx.actor.userId), /stays on it/);
        expect((await membersOf(board)).map(m => m.personId)).toEqual([fx.actor.userId]);
      });

      it('refuses to remove a person who is not on the project', async () => {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Nobody else',
          description: '',
          deadline: null,
          memberIds: [],
        });

        await refusedWith(fx.repo.removeProjectMember(fx.actor, board.id, fx.memberId), /not on this project/);
      });

      it('refuses a picked person who is not in the camp', async () => {
        const outsider = '00000000-0000-4000-8000-00000000dead';

        await expect(
          fx.repo.createBoard(fx.actor, { name: 'Outsider', description: '', deadline: null, memberIds: [outsider] }),
        ).rejects.toMatchObject({ kind: 'kanban-validation' });
        expect(await boardNamesFor(fx.actor)).not.toContain('Outsider');
      });

      it('lets an owner see a project they are not on and write to it; a staff member not on it sees and writes nothing', async () => {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Owner off the list',
          description: '',
          deadline: null,
          memberIds: [],
        });
        const todo = columnNamed(board, 'To Do');
        const owner = fx.secondOwner;

        expect(await boardNamesFor(owner)).toContain('Owner off the list');
        expect(await fx.repo.listTasks(owner.userId, owner.orgId, board.id)).toEqual([]);
        await fx.repo.createTask(owner, board.id, taskInput(todo.id, { title: 'Owner task' }));
        expect((await tasksOf(board)).map(t => t.title)).toEqual(['Owner task']);

        const staff = fx.staff;
        expect(await boardNamesFor(staff)).not.toContain('Owner off the list');
        expect(await fx.repo.listTasks(staff.userId, staff.orgId, board.id)).toEqual([]);
        await refusedWith(fx.repo.createTask(staff, board.id, taskInput(todo.id)), /.+/);

        expect((await membersOf(board)).map(m => m.personId)).toEqual([fx.actor.userId]);
      });

      it('lets an owner who is a member see the project and write to it, as staff do', async () => {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Owner on the list',
          description: '',
          deadline: null,
          memberIds: [],
        });
        const todo = columnNamed(board, 'To Do');
        const owner = fx.secondOwner;

        await fx.repo.addProjectMember(fx.actor, board.id, owner.userId);

        expect(await boardNamesFor(owner)).toContain('Owner on the list');
        const task = await fx.repo.createTask(owner, board.id, taskInput(todo.id, { title: 'Owner task' }));
        expect(task.title).toBe('Owner task');
        expect((await tasksOf(board)).map(t => t.title)).toEqual(['Owner task']);
      });

      it('lets an owner create a project, and then see and write to it as its creator', async () => {
        const owner = fx.secondOwner;
        const board = await fx.repo.createBoard(owner, {
          name: 'Made by an owner',
          description: '',
          deadline: null,
          memberIds: [fx.memberId],
        });

        const members = await fx.repo.listProjectMembers(owner.userId, owner.orgId, board.id);
        expect(members.map(m => [m.personId, m.role])).toEqual([
          [owner.userId, 'creator'],
          [fx.memberId, 'member'],
        ]);
        expect(await boardNamesFor(owner)).toContain('Made by an owner');
        const todo = columnNamed(board, 'To Do');
        await fx.repo.createTask(owner, board.id, taskInput(todo.id));
        expect((await fx.repo.listTasks(owner.userId, owner.orgId, board.id)).length).toBe(1);
      });

      it('lets an owner who is a member delete the project', async () => {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Deletable',
          description: '',
          deadline: null,
          memberIds: [fx.memberId],
        });

        await fx.repo.addProjectMember(fx.actor, board.id, fx.secondOwner.userId);
        await fx.repo.deleteBoard(fx.secondOwner, board.id, { expectedVersion: 1 });
        expect(await boardNamesFor(fx.actor)).not.toContain('Deletable');
      });

      it('lets an admin delete a project they are not on', async () => {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Admin clears it',
          description: '',
          deadline: null,
          memberIds: [],
        });

        await fx.repo.deleteBoard(fx.admin, board.id, { expectedVersion: 1 });
        expect(await boardNamesFor(fx.actor)).not.toContain('Admin clears it');
      });

      it('refuses a staff login a write to a project they are not on', async () => {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Not yours',
          description: '',
          deadline: null,
          memberIds: [],
        });
        const todo = columnNamed(board, 'To Do');

        await expect(fx.repo.createTask(fx.staff, board.id, taskInput(todo.id))).rejects.toThrow();
        expect(await tasksOf(board)).toEqual([]);
      });
    });
  });
}
