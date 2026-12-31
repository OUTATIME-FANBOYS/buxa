import { randomUUID } from 'node:crypto';
import {
  canAddProjectMember,
  canManageProjectMembers,
  canRemoveProjectMember,
  canSetProjectAccess,
  canSeeProject,
  initialProjectMembers,
  settle,
  type Actor,
  type ProjectAccess,
  type Role,
} from '@buxa/domain';
import {
  datesInOrder,
  DUE_BEFORE_START,
  type ActivityItem,
  type Board,
  type BoardChanges,
  type BoardDeleteInput,
  type BoardInput,
  type BoardUpdateInput,
  type CampPerson,
  type Column,
  type ColumnInput,
  type ColumnMoveInput,
  type ColumnUpdateInput,
  type Comment,
  type CommentInput,
  type DeleteColumnInput,
  type ProjectMember,
  type Subtask,
  type SubtaskInput,
  type Task,
  type TaskCreateInput,
  type TaskUpdateInput,
} from '@buxa/contracts';
import type { KanbanRepository } from './KanbanRepository';
import {
  BoardNotFoundError,
  BoardVersionConflictError,
  ColumnNotFoundError,
  ColumnVersionConflictError,
  KanbanValidationError,
  ProjectMemberRefusedError,
  SubtaskNotFoundError,
  TaskNotFoundError,
  TaskVersionConflictError,
} from './errors';
import {
  ACTIVITY_LIMIT,
  columnOrderAfterMove,
  completedAtFor,
  DEFAULT_COLUMNS,
  describeTaskChanges,
  EXPIRED_RESTORE,
  isRestoreExpired,
  placeInColumn,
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

/** A project membership row (the in-memory form of project_members). */
interface StoredProjectMember {
  boardId: string;
  orgId: string;
  personId: string;
  role: ProjectMember['role'];
  access: ProjectAccess;
  addedAt: string;
}

/**
 * The staff board in memory, for tests and local runs without a database. It keeps the Postgres adapter's rules: a user reads a
 * camp's board only when they are a member (what row-level security does there), a task's column must be on its own board, deleted
 * rows are kept but read as absent, and each change writes its activity line before the call returns. Membership is registered with
 * addMember, as a login's camp membership is.
 */
export class InMemoryKanbanRepository implements KanbanRepository {
  private boards: StoredBoard[] = [];
  private columns: StoredColumn[] = [];
  private tasks: StoredTask[] = [];
  private subtasks: StoredSubtask[] = [];
  private comments: StoredComment[] = [];
  private activity: StoredActivity[] = [];
  /** Camp membership: each login's role in each camp, and the name shown for it. */
  private members = new Map<string, Role>();
  private names = new Map<string, string>();
  /** Project membership. A row is kept only while the person is on the project. */
  private projectMembers: StoredProjectMember[] = [];
  /** Camper @-mentions on tasks. This store does not model campers, so a name comes from the name map, or 'Camper'. */
  private childMentions: Array<{ orgId: string; taskId: string; personId: string }> = [];

  /** Registers a login's membership of a camp with its role. Defaults keep older tests: an owner, named 'Camp member'. */
  addMember(orgId: string, userId: string, role: Role = 'owner', name = 'Camp member'): void {
    this.members.set(memberKey(orgId, userId), role);
    this.names.set(userId, name);
  }

  /** Names a camper for the child-mention tests. A camper is not a login, so this adds no membership. */
  nameCamper(personId: string, name: string): void {
    this.names.set(personId, name);
  }

  listCampPeople(userId: string, orgId: string, namedOnly = false): Promise<CampPerson[]> {
    const named = new Set<string | null>([
      userId,
      ...this.projectMembers.map(m => m.personId),
      ...this.tasks.map(t => t.assigneeId),
      ...this.comments.map(c => c.authorId),
      ...this.activity.map(a => a.actorId),
    ]);

    return settle(() =>
      !this.isMember(orgId, userId)
        ? []
        : [...this.members.keys()]
            .filter(key => key.startsWith(orgId + ':'))
            .map(key => key.slice(orgId.length + 1))
            .filter(id => !namedOnly || named.has(id))
            .map(id => ({ id, name: this.names.get(id) ?? '' }))
            .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
    );
  }

  listBoards(userId: string, orgId: string): Promise<Board[]> {
    return settle(() =>
      this.boards
        .filter(b => b.orgId === orgId && this.canSee(orgId, userId, b.id))
        .map(b => boardView(b, this.columns)),
    );
  }

  listProjectMembers(userId: string, orgId: string, boardId: string): Promise<ProjectMember[]> {
    return settle(() => {
      if (!this.canSee(orgId, userId, boardId)) {
        return [];
      }

      return this.projectMembersOf(boardId).map(m => this.memberView(m));
    });
  }

  addProjectMember(actor: Actor, boardId: string, personId: string): Promise<ProjectMember> {
    return settle(() => {
      this.assertCanManageMembers(actor);
      if (!this.canSee(actor.orgId, actor.userId, boardId) || !this.boardIn(actor.orgId, boardId)) {
        throw new BoardNotFoundError();
      }
      const decision = canAddProjectMember(this.projectMembersOf(boardId), personId);
      if (!decision.allow) {
        throw new ProjectMemberRefusedError(decision.reason);
      }
      if (!this.isMember(actor.orgId, personId)) {
        throw new KanbanValidationError('Only people in this camp can be added to a project.');
      }
      const row: StoredProjectMember = {
        boardId,
        orgId: actor.orgId,
        personId,
        role: 'member',
        access: 'edit',
        addedAt: now(),
      };
      this.projectMembers.push(row);
      this.log(actor, boardId, { verb: 'added to project', detail: this.names.get(personId) ?? '' });

      return this.memberView(row);
    });
  }

  setProjectMemberAccess(actor: Actor, boardId: string, personId: string, access: ProjectAccess): Promise<void> {
    return settle(() => {
      this.assertCanManageMembers(actor);
      if (!this.canSee(actor.orgId, actor.userId, boardId) || !this.boardIn(actor.orgId, boardId)) {
        throw new BoardNotFoundError();
      }
      const decision = canSetProjectAccess(this.projectMembersOf(boardId), personId);
      if (!decision.allow) {
        throw new ProjectMemberRefusedError(decision.reason);
      }
      const row = this.projectMembers.find(m => m.boardId === boardId && m.personId === personId);
      if (row && row.access !== access) {
        row.access = access;
        this.log(actor, boardId, {
          verb: 'changed access on project',
          detail: `${this.names.get(personId) ?? ''}: ${access}`,
        });
      }
    });
  }

  removeProjectMember(actor: Actor, boardId: string, personId: string): Promise<void> {
    return settle(() => {
      this.assertCanManageMembers(actor);
      if (!this.canSee(actor.orgId, actor.userId, boardId) || !this.boardIn(actor.orgId, boardId)) {
        throw new BoardNotFoundError();
      }
      const decision = canRemoveProjectMember(this.projectMembersOf(boardId), personId);
      if (!decision.allow) {
        throw new ProjectMemberRefusedError(decision.reason);
      }
      this.projectMembers = this.projectMembers.filter(m => !(m.boardId === boardId && m.personId === personId));
      this.log(actor, boardId, { verb: 'removed from project', detail: this.names.get(personId) ?? '' });
    });
  }

  listTasks(userId: string, orgId: string, boardId: string): Promise<Task[]> {
    return settle(() => {
      if (!this.canSee(orgId, userId, boardId) || !this.boardIn(orgId, boardId)) {
        return [];
      }
      const columnPosition = (t: StoredTask) => this.columnOf(t.columnId)?.position ?? 0;

      return this.tasks
        .filter(t => t.orgId === orgId && t.boardId === boardId && t.deletedAt === null)
        .sort((a, b) => columnPosition(a) - columnPosition(b) || byPosition(a, b))
        .map(t => taskView(t, this.subtasks, this.comments));
    });
  }

  listTaskChildMentions(userId: string, orgId: string, boardId: string) {
    return settle(() => {
      if (!this.canSee(orgId, userId, boardId)) {
        return [];
      }
      const live = new Set(
        this.tasks.filter(t => t.orgId === orgId && t.boardId === boardId && t.deletedAt === null).map(t => t.id),
      );

      return this.childMentions
        .filter(m => m.orgId === orgId && live.has(m.taskId))
        .map(m => ({ taskId: m.taskId, personId: m.personId, name: this.names.get(m.personId) ?? 'Camper' }));
    });
  }

  addTaskChildMention(actor: Actor, taskId: string, personId: string): Promise<void> {
    return settle(() => {
      this.taskVisibleTo(actor, taskId);
      const exists = this.childMentions.some(
        m => m.orgId === actor.orgId && m.taskId === taskId && m.personId === personId,
      );
      if (!exists) {
        this.childMentions.push({ orgId: actor.orgId, taskId, personId });
      }
    });
  }

  removeTaskChildMention(actor: Actor, taskId: string, personId: string): Promise<void> {
    return settle(() => {
      this.taskVisibleTo(actor, taskId);
      this.childMentions = this.childMentions.filter(
        m => !(m.orgId === actor.orgId && m.taskId === taskId && m.personId === personId),
      );
    });
  }

  listActivity(userId: string, orgId: string, boardId: string): Promise<ActivityItem[]> {
    return settle(() => {
      if (!this.canSee(orgId, userId, boardId)) {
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
      if (!this.canSee(orgId, userId, boardId)) {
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
      const members = initialProjectMembers(actor.userId, input.memberIds ?? []);
      if (members.some(m => !this.isMember(actor.orgId, m.personId))) {
        throw new KanbanValidationError('Only people in this camp can be added to a project.');
      }
      const board: StoredBoard = {
        id: randomUUID(),
        version: 1,
        orgId: actor.orgId,
        name: input.name,
        description: input.description,
        deadline: input.deadline,
        createdAt: now(),
      };
      this.boards.push(board);
      for (const m of members) {
        this.projectMembers.push({
          boardId: board.id,
          orgId: actor.orgId,
          access: 'edit',
          personId: m.personId,
          role: m.role,
          addedAt: now(),
        });
      }
      DEFAULT_COLUMNS.forEach((column, i) =>
        this.columns.push({
          id: randomUUID(),
          version: 1,
          orgId: actor.orgId,
          boardId: board.id,
          name: column.name,
          kind: column.kind,
          position: i + 1,
          deletedAt: null,
        }),
      );
      this.log(actor, board.id, { verb: 'created board', detail: board.name });

      return boardView(board, this.columns);
    });
  }

  updateBoard(actor: Actor, boardId: string, patch: BoardUpdateInput): Promise<Board> {
    return settle(() => {
      const board = this.boardVisibleTo(actor, boardId);
      if (!board) {
        throw new BoardNotFoundError();
      }
      if (board.version !== patch.expectedVersion) {
        throw new BoardVersionConflictError(board.version, boardView(board, this.columns));
      }
      const name = patch.name ?? board.name;
      const description = patch.description ?? board.description;
      const deadline = patch.deadline !== undefined ? patch.deadline : board.deadline;
      const lines: ActivityLine[] = [];
      if (name !== board.name) {
        lines.push({ verb: 'renamed board', detail: `from “${board.name}”` });
      }
      if (description !== board.description) {
        lines.push({ verb: 'edited the description of board', detail: '' });
      }
      if (deadline !== board.deadline) {
        lines.push({ verb: 'changed the deadline of board', detail: deadline ?? 'none' });
      }
      if (lines.length > 0) {
        Object.assign(board, { name, description, deadline, version: board.version + 1 });
        for (const line of lines) {
          this.log(actor, board.id, line);
        }
      }

      return boardView(board, this.columns);
    });
  }

  deleteBoard(actor: Actor, boardId: string, input: BoardDeleteInput): Promise<void> {
    return settle(() => {
      const board = this.boardVisibleTo(actor, boardId);
      if (!board) {
        throw new BoardNotFoundError();
      }
      if (board.version !== input.expectedVersion) {
        throw new BoardVersionConflictError(board.version, boardView(board, this.columns));
      }
      const taskIds = new Set(this.tasks.filter(t => t.boardId === boardId).map(t => t.id));
      this.tasks = this.tasks.filter(t => t.boardId !== boardId);
      this.subtasks = this.subtasks.filter(s => !taskIds.has(s.taskId));
      this.comments = this.comments.filter(c => !taskIds.has(c.taskId));
      this.columns = this.columns.filter(c => c.boardId !== boardId);
      this.activity = this.activity.filter(a => a.boardId !== boardId);
      this.boards = this.boards.filter(b => b.id !== boardId);
    });
  }

  createColumn(actor: Actor, boardId: string, input: ColumnInput): Promise<Column> {
    return settle(() => {
      const board = this.boardVisibleTo(actor, boardId);
      if (!board) {
        throw new BoardNotFoundError();
      }
      const siblings = this.columns.filter(c => c.boardId === boardId);
      const column: StoredColumn = {
        id: randomUUID(),
        version: 1,
        orgId: actor.orgId,
        boardId,
        name: input.name,
        kind: input.kind,
        position: Math.max(0, ...siblings.map(c => c.position)) + 1,
        deletedAt: null,
      };
      this.columns.push(column);
      this.log(actor, boardId, { verb: 'added column', detail: column.name });

      return columnView(column);
    });
  }

  updateColumn(actor: Actor, columnId: string, patch: ColumnUpdateInput): Promise<Column> {
    return settle(() => {
      const column = this.liveColumnVisibleTo(actor, columnId);
      if (!column) {
        throw new ColumnNotFoundError();
      }
      if (column.version !== patch.expectedVersion) {
        throw new ColumnVersionConflictError(column.version, columnView(column));
      }
      const before = { ...column };
      const name = patch.name ?? column.name;
      const kind = patch.kind ?? column.kind;
      if (name === before.name && kind === before.kind) {
        return columnView(column);
      }
      column.name = name;
      column.kind = kind;
      column.version += 1;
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

  moveColumn(actor: Actor, columnId: string, input: ColumnMoveInput): Promise<Column> {
    return settle(() => {
      const column = this.liveColumnVisibleTo(actor, columnId);
      if (!column) {
        throw new ColumnNotFoundError();
      }
      if (column.version !== input.expectedVersion) {
        throw new ColumnVersionConflictError(column.version, columnView(column));
      }
      const beforeColumnId = input.beforeColumnId ?? null;
      if (beforeColumnId === columnId) {
        throw new KanbanValidationError('Place the column somewhere else.');
      }
      if (beforeColumnId !== null) {
        const target = this.liveColumnIn(actor.orgId, beforeColumnId);
        if (!target || target.boardId !== column.boardId) {
          throw new ColumnNotFoundError();
        }
      }
      const order = this.liveColumnsOf(column.boardId)
        .sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map(c => c.id);
      const next = columnOrderAfterMove(order, columnId, beforeColumnId);
      if (next.every((id, i) => id === order[i])) {
        return columnView(column);
      }
      next.forEach((id, i) => {
        const placed = this.columns.find(c => c.id === id);
        if (placed) {
          placed.position = i + 1;
        }
      });
      column.version += 1;
      this.log(actor, column.boardId, { verb: 'moved column', detail: column.name });

      return columnView(column);
    });
  }

  deleteColumn(actor: Actor, columnId: string, input: DeleteColumnInput): Promise<void> {
    return settle(() => {
      const column = this.liveColumnVisibleTo(actor, columnId);
      if (!column) {
        throw new ColumnNotFoundError();
      }
      if (column.version !== input.expectedVersion) {
        throw new ColumnVersionConflictError(column.version, columnView(column));
      }
      if (input.moveToColumnId === columnId) {
        throw new KanbanValidationError('Move the tasks to a different column.');
      }
      const target = this.liveColumnIn(actor.orgId, input.moveToColumnId);
      if (!target || target.boardId !== column.boardId) {
        throw new ColumnNotFoundError();
      }
      const moving = this.tasks.filter(t => t.columnId === columnId).sort(byPosition);
      const base = Math.max(0, ...this.tasks.filter(t => t.columnId === target.id).map(t => t.position));
      moving.forEach((task, i) => {
        task.position = base + i + 1;
        task.columnId = target.id;
        task.completedAt = completedAtFor(target.kind, task.completedAt, now());
        task.version += 1;
      });
      column.deletedAt = now();
      column.version += 1;
      this.log(actor, column.boardId, {
        verb: 'deleted column',
        detail: `${column.name}, tasks moved to ${target.name}`,
      });
    });
  }

  restoreColumn(actor: Actor, columnId: string): Promise<Column> {
    return settle(() => {
      const column = this.columns.find(
        c =>
          c.id === columnId &&
          c.orgId === actor.orgId &&
          c.deletedAt !== null &&
          this.canSee(actor.orgId, actor.userId, c.boardId),
      );
      if (!column) {
        throw new ColumnNotFoundError();
      }
      if (isRestoreExpired(column.deletedAt)) {
        throw new KanbanValidationError(EXPIRED_RESTORE);
      }
      const siblings = this.columns.filter(c => c.boardId === column.boardId);
      column.position = Math.max(0, ...siblings.map(c => c.position)) + 1;
      column.deletedAt = null;
      column.version += 1;
      this.log(actor, column.boardId, { verb: 'restored column', detail: column.name });

      return columnView(column);
    });
  }

  createTask(actor: Actor, boardId: string, input: TaskCreateInput): Promise<Task> {
    return settle(() => {
      if (!this.canSee(actor.orgId, actor.userId, boardId) || !this.boardIn(actor.orgId, boardId)) {
        throw new BoardNotFoundError();
      }
      const column = this.liveColumnIn(actor.orgId, input.columnId);
      if (!column || column.boardId !== boardId) {
        throw new ColumnNotFoundError();
      }
      this.assertMember(actor.orgId, input.assigneeId);
      const placed = placeInColumn(this.liveTasksIn(column.id), null);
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
        position: placed?.position ?? 1,
        archived: false,
        completedAt: completedAtFor(column.kind, null, now()),
        version: 1,
        deletedAt: null,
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
      const task = this.taskVisibleTo(actor, taskId);
      if (task.version !== patch.expectedVersion) {
        throw new TaskVersionConflictError(task.version, taskView(task, this.subtasks, this.comments));
      }
      const current = this.columnOf(task.columnId);
      if (!current) {
        throw new ColumnNotFoundError();
      }
      const target = this.liveColumnIn(actor.orgId, patch.columnId ?? task.columnId);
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
      let reassign = new Map<string, number>();
      if (moving || reordering) {
        const siblings = this.liveTasksIn(target.id).filter(t => t.id !== task.id);
        const placed = placeInColumn(siblings, patch.beforeTaskId ?? null);
        if (placed === undefined) {
          throw new TaskNotFoundError();
        }
        position = placed.position;
        reassign = placed.reassign;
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

      for (const [id, pos] of reassign) {
        const sibling = this.tasks.find(t => t.id === id);
        if (sibling) {
          sibling.position = pos;
        }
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
      const task = this.taskVisibleTo(actor, taskId);
      task.deletedAt = now();
      task.version += 1;
      this.log(actor, task.boardId, { verb: 'deleted', detail: '' }, task);
    });
  }

  restoreTask(actor: Actor, taskId: string): Promise<Task> {
    return settle(() => {
      const task = this.tasks.find(
        t =>
          t.id === taskId &&
          t.orgId === actor.orgId &&
          t.deletedAt !== null &&
          this.canSee(actor.orgId, actor.userId, t.boardId),
      );
      if (!task) {
        throw new TaskNotFoundError();
      }
      if (isRestoreExpired(task.deletedAt)) {
        throw new KanbanValidationError(EXPIRED_RESTORE);
      }
      const column = this.columnOf(task.columnId);
      if (!column || column.deletedAt !== null) {
        throw new KanbanValidationError('Restore its column first.');
      }
      const placed = placeInColumn(this.liveTasksIn(column.id), null);
      Object.assign(task, { deletedAt: null, position: placed?.position ?? 1, version: task.version + 1 });
      this.log(actor, task.boardId, { verb: 'restored task', detail: '' }, task);

      return taskView(task, this.subtasks, this.comments);
    });
  }

  addComment(actor: Actor, taskId: string, input: CommentInput): Promise<Comment> {
    return settle(() => {
      const task = this.taskVisibleTo(actor, taskId);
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
      const task = this.taskVisibleTo(actor, taskId);
      const subtask: StoredSubtask = { id: randomUUID(), orgId: actor.orgId, taskId, title: input.title, done: false };
      this.subtasks.push(subtask);
      this.log(actor, task.boardId, { verb: 'added a subtask to', detail: `“${input.title}”` }, task);

      return subtaskView(subtask);
    });
  }

  toggleSubtask(actor: Actor, taskId: string, subtaskId: string): Promise<Subtask> {
    return settle(() => {
      const task = this.taskVisibleTo(actor, taskId);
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

  /** Writes one activity line. The task's id and title are kept when given; a board-level line passes no task. */
  private log(actor: Actor, boardId: string, line: ActivityLine, task?: StoredTask | null): void {
    this.activity.push({
      id: randomUUID(),
      orgId: actor.orgId,
      boardId,
      taskId: task ? task.id : null,
      taskTitle: task ? task.title : null,
      actorId: actor.userId,
      verb: line.verb,
      detail: line.detail,
      at: now(),
    });
  }

  private isMember(orgId: string, userId: string): boolean {
    return this.members.has(memberKey(orgId, userId));
  }

  /**
   * Whether the login may see the project: the same rule as can_see_project, read from libs/domain. An admin and an owner see every project;
   * everyone else, owners included, sees it only as a project member.
   */
  private canSee(orgId: string, userId: string, boardId: string): boolean {
    const role = this.members.get(memberKey(orgId, userId));
    if (!role) {
      return false;
    }
    const onProject = this.projectMembers.some(
      m => m.orgId === orgId && m.boardId === boardId && m.personId === userId,
    );

    return canSeeProject({ role }, onProject);
  }

  /** The project's members, creator first, then in the order they were added (the same order the database reads). */
  private projectMembersOf(boardId: string): StoredProjectMember[] {
    return this.projectMembers
      .filter(m => m.boardId === boardId)
      .sort((a, b) => {
        if (a.role !== b.role) {
          return a.role === 'creator' ? -1 : 1;
        }

        return a.addedAt < b.addedAt ? -1 : a.addedAt > b.addedAt ? 1 : a.personId < b.personId ? -1 : 1;
      });
  }

  /** Adding and removing members needs the board permission. The database refuses anyone else on the project_members policies. */
  private assertCanManageMembers(actor: Actor): void {
    const role = this.members.get(memberKey(actor.orgId, actor.userId));
    if (!role || !canManageProjectMembers({ role })) {
      throw new Error('new row violates row-level security policy for table "project_members"');
    }
  }

  private memberView(m: StoredProjectMember): ProjectMember {
    return {
      personId: m.personId,
      name: this.names.get(m.personId) ?? '',
      role: m.role,
      access: m.access,
      addedAt: m.addedAt,
    };
  }

  /** A live task the login may see. A task on a project the login cannot see reads as missing, as it does under row-level security. */
  private taskVisibleTo(actor: Actor, taskId: string): StoredTask {
    const task = this.taskIn(actor.orgId, taskId);
    if (!this.canSee(actor.orgId, actor.userId, task.boardId)) {
      throw new TaskNotFoundError();
    }

    return task;
  }

  private assertMember(orgId: string, userId: string | null | undefined): void {
    if (userId && !this.members.has(memberKey(orgId, userId))) {
      throw new KanbanValidationError('Choose a member of this camp.');
    }
  }

  private boardIn(orgId: string, boardId: string): StoredBoard | undefined {
    return this.boards.find(b => b.id === boardId && b.orgId === orgId);
  }

  /** The board when the actor may see it (an owner must be a member), otherwise undefined, which reads as not found. */
  private boardVisibleTo(actor: Actor, boardId: string): StoredBoard | undefined {
    const board = this.boardIn(actor.orgId, boardId);

    return board && this.canSee(actor.orgId, actor.userId, boardId) ? board : undefined;
  }

  /** The live column when the actor may see its board, otherwise undefined, which reads as not found. */
  private liveColumnVisibleTo(actor: Actor, columnId: string): StoredColumn | undefined {
    const column = this.liveColumnIn(actor.orgId, columnId);

    return column && this.canSee(actor.orgId, actor.userId, column.boardId) ? column : undefined;
  }

  /** Any column of the camp, live or deleted. */
  private columnOf(columnId: string, orgId?: string): StoredColumn | undefined {
    return this.columns.find(c => c.id === columnId && (orgId === undefined || c.orgId === orgId));
  }

  /** A live column of the camp, or undefined when it is missing or soft-deleted. */
  private liveColumnIn(orgId: string, columnId: string): StoredColumn | undefined {
    return this.columns.find(c => c.id === columnId && c.orgId === orgId && c.deletedAt === null);
  }

  private liveColumnsOf(boardId: string): StoredColumn[] {
    return this.columns.filter(c => c.boardId === boardId && c.deletedAt === null);
  }

  /** The live tasks of a column, which is what a placement is measured against. */
  private liveTasksIn(columnId: string): StoredTask[] {
    return this.tasks.filter(t => t.columnId === columnId && t.deletedAt === null);
  }

  /** A live task of the camp. Soft-deleted tasks read as missing. */
  private taskIn(orgId: string, taskId: string): StoredTask {
    const task = this.tasks.find(t => t.id === taskId && t.orgId === orgId && t.deletedAt === null);
    if (!task) {
      throw new TaskNotFoundError();
    }

    return task;
  }
}

const byPosition = (a: { position: number; id: string }, b: { position: number; id: string }) =>
  a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
