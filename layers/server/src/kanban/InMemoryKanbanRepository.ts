import { randomUUID } from 'node:crypto';
import { settle, type Actor } from '@buxa/domain';
import {
  datesInOrder,
  DUE_BEFORE_START,
  type ActivityItem,
  type Board,
  type BoardChanges,
  type BoardInput,
  type Column,
  type ColumnInput,
  type ColumnPatch,
  type Comment,
  type CommentInput,
  type Subtask,
  type SubtaskInput,
  type Task,
  type TaskCreateInput,
  type TaskUpdateInput,
} from '@buxa/contracts';
import type { KanbanRepository } from './KanbanRepository';
import {
  BoardNotFoundError,
  ColumnNotFoundError,
  KanbanValidationError,
  SubtaskNotFoundError,
  TaskNotFoundError,
  TaskVersionConflictError,
} from './errors';
import {
  ACTIVITY_LIMIT,
  completedAtFor,
  DEFAULT_COLUMNS,
  describeTaskChanges,
  positionFor,
  type ActivityLine,
} from './rules';
import {
  activityView,
  boardView,
  columnView,
  commentView,
  subtaskView,
  taskFields,
  taskView,
  type StoredActivity,
  type StoredBoard,
  type StoredColumn,
  type StoredComment,
  type StoredSubtask,
  type StoredTask,
} from './InMemoryKanbanViews';

const now = () => new Date().toISOString();
const memberKey = (orgId: string, userId: string) => `${orgId}:${userId}`;

/**
 * The staff board in memory, for tests and local runs without a database. It keeps the Postgres adapter's rules: a user reads a
 * camp's board only when they are a member (what row-level security does there), a task's column must be on its own board, and each
 * change writes its activity line before the call returns. Membership is registered with addMember, as a login's camp membership is.
 */
export class InMemoryKanbanRepository implements KanbanRepository {
  private boards: StoredBoard[] = [];
  private columns: StoredColumn[] = [];
  private tasks: StoredTask[] = [];
  private subtasks: StoredSubtask[] = [];
  private comments: StoredComment[] = [];
  private activity: StoredActivity[] = [];
  private members = new Set<string>();

  addMember(orgId: string, userId: string): void {
    this.members.add(memberKey(orgId, userId));
  }

  listBoards(userId: string, orgId: string): Promise<Board[]> {
    return settle(() => {
      if (!this.isMember(orgId, userId)) {
        return [];
      }

      return this.boards.filter(b => b.orgId === orgId).map(b => boardView(b, this.columns));
    });
  }

  listTasks(userId: string, orgId: string, boardId: string): Promise<Task[]> {
    return settle(() => {
      if (!this.isMember(orgId, userId) || !this.boardIn(orgId, boardId)) {
        return [];
      }
      const columnPosition = (t: StoredTask) => this.columnOf(t.columnId)?.position ?? 0;

      return this.tasks
        .filter(t => t.orgId === orgId && t.boardId === boardId)
        .sort((a, b) => columnPosition(a) - columnPosition(b) || a.position - b.position)
        .map(t => taskView(t, this.subtasks, this.comments));
    });
  }

  listActivity(userId: string, orgId: string, boardId: string): Promise<ActivityItem[]> {
    return settle(() => {
      if (!this.isMember(orgId, userId)) {
        return [];
      }

      return this.activity
        .filter(a => a.orgId === orgId && a.boardId === boardId)
        .reverse()
        .slice(0, ACTIVITY_LIMIT)
        .map(activityView);
    });
  }

  boardChanges(userId: string, orgId: string, boardId: string): Promise<BoardChanges> {
    return settle(() => {
      if (!this.isMember(orgId, userId)) {
        return { changedAt: null, revision: 0 };
      }
      const lines = this.activity.filter(a => a.orgId === orgId && a.boardId === boardId);
      // Activity times are ISO strings in one format, so they compare as text.
      const changedAt = lines.reduce<string | null>(
        (latest, a) => (latest === null || a.at > latest ? a.at : latest),
        null,
      );

      return { changedAt, revision: lines.length };
    });
  }

  createBoard(actor: Actor, input: BoardInput): Promise<Board> {
    return settle(() => {
      const board: StoredBoard = {
        id: randomUUID(),
        orgId: actor.orgId,
        name: input.name,
        description: input.description,
        deadline: input.deadline,
        createdAt: now(),
      };
      this.boards.push(board);
      DEFAULT_COLUMNS.forEach((column, i) =>
        this.columns.push({
          id: randomUUID(),
          orgId: actor.orgId,
          boardId: board.id,
          name: column.name,
          kind: column.kind,
          position: i + 1,
        }),
      );
      this.log(actor, board.id, { verb: 'created board', detail: board.name });

      return boardView(board, this.columns);
    });
  }

  createColumn(actor: Actor, boardId: string, input: ColumnInput): Promise<Column> {
    return settle(() => {
      const board = this.boardIn(actor.orgId, boardId);
      if (!board) {
        throw new BoardNotFoundError();
      }
      const siblings = this.columns.filter(c => c.boardId === boardId);
      const column: StoredColumn = {
        id: randomUUID(),
        orgId: actor.orgId,
        boardId,
        name: input.name,
        kind: input.kind,
        position: Math.max(0, ...siblings.map(c => c.position)) + 1,
      };
      this.columns.push(column);
      this.log(actor, boardId, { verb: 'added column', detail: column.name });

      return columnView(column);
    });
  }

  updateColumn(actor: Actor, columnId: string, patch: ColumnPatch): Promise<Column> {
    return settle(() => {
      const column = this.columnOf(columnId, actor.orgId);
      if (!column) {
        throw new ColumnNotFoundError();
      }
      const before = { ...column };
      column.name = patch.name ?? column.name;
      column.kind = patch.kind ?? column.kind;
      if (before.name !== column.name) {
        this.log(actor, column.boardId, { verb: 'renamed column', detail: `from “${before.name}”` });
      }
      if (before.kind !== column.kind) {
        for (const task of this.tasks.filter(t => t.columnId === columnId)) {
          task.completedAt = completedAtFor(column.kind, task.completedAt, now());
          task.version += 1;
        }
        this.log(actor, column.boardId, {
          verb: 'changed the kind of column',
          detail: `${column.name}, ${column.kind}`,
        });
      }

      return columnView(column);
    });
  }

  deleteColumn(actor: Actor, columnId: string, moveToColumnId: string): Promise<void> {
    return settle(() => {
      const column = this.columnOf(columnId, actor.orgId);
      if (!column) {
        throw new ColumnNotFoundError();
      }
      if (moveToColumnId === columnId) {
        throw new KanbanValidationError('Move the tasks to a different column.');
      }
      const target = this.columnOf(moveToColumnId, actor.orgId);
      if (!target || target.boardId !== column.boardId) {
        throw new ColumnNotFoundError();
      }
      const moving = this.tasks.filter(t => t.columnId === columnId).sort((a, b) => a.position - b.position);
      for (const task of moving) {
        const siblings = this.tasks.filter(t => t.columnId === target.id);
        task.position = positionFor(siblings, null) ?? 1;
        task.columnId = target.id;
        task.completedAt = completedAtFor(target.kind, task.completedAt, now());
        task.version += 1;
      }
      this.columns = this.columns.filter(c => c.id !== columnId);
      this.log(actor, column.boardId, {
        verb: 'deleted column',
        detail: `${column.name}, tasks moved to ${target.name}`,
      });
    });
  }

  createTask(actor: Actor, boardId: string, input: TaskCreateInput): Promise<Task> {
    return settle(() => {
      if (!this.boardIn(actor.orgId, boardId)) {
        throw new BoardNotFoundError();
      }
      const column = this.columnOf(input.columnId, actor.orgId);
      if (!column || column.boardId !== boardId) {
        throw new ColumnNotFoundError();
      }
      this.assertMember(actor.orgId, input.assigneeId);
      const siblings = this.tasks.filter(t => t.columnId === column.id);
      const task: StoredTask = {
        id: randomUUID(),
        orgId: actor.orgId,
        boardId,
        columnId: column.id,
        title: input.title,
        description: input.description,
        priority: input.priority,
        assigneeId: input.assigneeId,
        start: input.start,
        due: input.due,
        position: positionFor(siblings, null) ?? 1,
        archived: false,
        completedAt: completedAtFor(column.kind, null, now()),
        version: 1,
        createdBy: actor.userId,
        createdAt: now(),
      };
      this.tasks.push(task);
      this.log(actor, boardId, { verb: 'created', detail: `in ${column.name}` }, task);

      return taskView(task, this.subtasks, this.comments);
    });
  }

  updateTask(actor: Actor, taskId: string, patch: TaskUpdateInput): Promise<Task> {
    return settle(() => {
      const task = this.taskIn(actor.orgId, taskId);
      if (task.version !== patch.expectedVersion) {
        throw new TaskVersionConflictError(task.version, taskView(task, this.subtasks, this.comments));
      }
      const current = this.columnOf(task.columnId);
      if (!current) {
        throw new ColumnNotFoundError();
      }
      const target = this.columnOf(patch.columnId ?? task.columnId, actor.orgId);
      if (!target || target.boardId !== task.boardId) {
        throw new ColumnNotFoundError();
      }
      this.assertMember(actor.orgId, patch.assigneeId);
      const start = patch.start !== undefined ? patch.start : task.start;
      const due = patch.due !== undefined ? patch.due : task.due;
      if (!datesInOrder(start, due)) {
        throw new KanbanValidationError(DUE_BEFORE_START);
      }

      const before = taskFields(task, current);
      const reordering = patch.beforeTaskId !== undefined;
      const moving = target.id !== task.columnId;
      let position = task.position;
      if (moving || reordering) {
        const siblings = this.tasks.filter(t => t.columnId === target.id && t.id !== task.id);
        const placed = positionFor(siblings, patch.beforeTaskId ?? null);
        if (placed === undefined) {
          throw new TaskNotFoundError();
        }
        position = placed;
      }
      const after = {
        ...before,
        title: patch.title ?? task.title,
        description: patch.description ?? task.description,
        priority: patch.priority ?? task.priority,
        assigneeId: patch.assigneeId !== undefined ? patch.assigneeId : task.assigneeId,
        start,
        due,
        archived: patch.archived ?? task.archived,
        columnId: target.id,
        columnName: target.name,
      };
      const lines = describeTaskChanges(before, after, reordering);
      if (lines.length === 0) {
        return taskView(task, this.subtasks, this.comments);
      }

      Object.assign(task, {
        title: after.title,
        description: after.description,
        priority: after.priority,
        assigneeId: after.assigneeId,
        start,
        due,
        archived: after.archived,
        columnId: target.id,
        position,
        completedAt: completedAtFor(target.kind, task.completedAt, now()),
        version: task.version + 1,
      });
      for (const line of lines) {
        this.log(actor, task.boardId, line, task);
      }

      return taskView(task, this.subtasks, this.comments);
    });
  }

  deleteTask(actor: Actor, taskId: string): Promise<void> {
    return settle(() => {
      const task = this.taskIn(actor.orgId, taskId);
      this.tasks = this.tasks.filter(t => t.id !== taskId);
      this.subtasks = this.subtasks.filter(s => s.taskId !== taskId);
      this.comments = this.comments.filter(c => c.taskId !== taskId);
      this.log(actor, task.boardId, { verb: 'deleted', detail: '' }, null, task.title);
    });
  }

  addComment(actor: Actor, taskId: string, input: CommentInput): Promise<Comment> {
    return settle(() => {
      const task = this.taskIn(actor.orgId, taskId);
      const comment: StoredComment = {
        id: randomUUID(),
        orgId: actor.orgId,
        taskId,
        authorId: actor.userId,
        body: input.body,
        at: now(),
      };
      this.comments.push(comment);
      this.log(actor, task.boardId, { verb: 'commented on', detail: '' }, task);

      return commentView(comment);
    });
  }

  addSubtask(actor: Actor, taskId: string, input: SubtaskInput): Promise<Subtask> {
    return settle(() => {
      const task = this.taskIn(actor.orgId, taskId);
      const subtask: StoredSubtask = { id: randomUUID(), orgId: actor.orgId, taskId, title: input.title, done: false };
      this.subtasks.push(subtask);
      this.log(actor, task.boardId, { verb: 'added a subtask to', detail: `“${input.title}”` }, task);

      return subtaskView(subtask);
    });
  }

  toggleSubtask(actor: Actor, taskId: string, subtaskId: string): Promise<Subtask> {
    return settle(() => {
      const task = this.taskIn(actor.orgId, taskId);
      const subtask = this.subtasks.find(s => s.id === subtaskId && s.taskId === taskId && s.orgId === actor.orgId);
      if (!subtask) {
        throw new SubtaskNotFoundError();
      }
      subtask.done = !subtask.done;
      this.log(
        actor,
        task.boardId,
        { verb: subtask.done ? 'checked off a subtask on' : 'unchecked a subtask on', detail: `“${subtask.title}”` },
        task,
      );

      return subtaskView(subtask);
    });
  }

  /** Writes one activity line. The task's id and title are kept when given; a deleted task passes its title and no task. */
  private log(actor: Actor, boardId: string, line: ActivityLine, task?: StoredTask | null, taskTitle?: string): void {
    this.activity.push({
      id: randomUUID(),
      orgId: actor.orgId,
      boardId,
      taskId: task ? task.id : null,
      taskTitle: task ? task.title : (taskTitle ?? null),
      actorId: actor.userId,
      verb: line.verb,
      detail: line.detail,
      at: now(),
    });
  }

  private isMember(orgId: string, userId: string): boolean {
    return this.members.has(memberKey(orgId, userId));
  }

  private assertMember(orgId: string, userId: string | null | undefined): void {
    if (userId && !this.members.has(memberKey(orgId, userId))) {
      throw new KanbanValidationError('Choose a member of this camp.');
    }
  }

  private boardIn(orgId: string, boardId: string): StoredBoard | undefined {
    return this.boards.find(b => b.id === boardId && b.orgId === orgId);
  }

  private columnOf(columnId: string, orgId?: string): StoredColumn | undefined {
    return this.columns.find(c => c.id === columnId && (orgId === undefined || c.orgId === orgId));
  }

  private taskIn(orgId: string, taskId: string): StoredTask {
    const task = this.tasks.find(t => t.id === taskId && t.orgId === orgId);
    if (!task) {
      throw new TaskNotFoundError();
    }

    return task;
  }
}
