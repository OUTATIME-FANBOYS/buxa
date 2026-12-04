import type { Pool, PoolClient } from 'pg';
import { withOrg } from '@buxa/db';
import type { Actor } from '@buxa/domain';
import type {
  ActivityItem,
  Board,
  BoardChanges,
  BoardInput,
  Column,
  ColumnInput,
  ColumnPatch,
  Comment,
  CommentInput,
  Subtask,
  SubtaskInput,
  Task,
  TaskCreateInput,
  TaskUpdateInput,
} from '@buxa/contracts';
import type { KanbanRepository } from './KanbanRepository';
import {
  readActivity,
  readBoard,
  readBoardChanges,
  readBoards,
  readColumn,
  readTask,
  readTasks,
} from './PgKanbanReads';
import {
  deleteColumnRow,
  deleteTaskRow,
  insertBoard,
  insertColumn,
  insertComment,
  insertSubtask,
  insertTask,
  toggleSubtaskRow,
  updateColumnRow,
  updateTaskRow,
} from './PgKanbanWrites';
import { BoardNotFoundError, ColumnNotFoundError } from './errors';

/**
 * Postgres adapter for the staff board. Every call runs in withOrg, so row-level security limits it to the camp the user belongs to
 * and to the roles the policies allow. Each write runs in one transaction with its activity line (see PgKanbanWrites.ts).
 */
export class PgKanbanRepository implements KanbanRepository {
  constructor(private readonly pool: Pool) {}

  listBoards(userId: string, orgId: string): Promise<Board[]> {
    return withOrg(this.pool, userId, orgId, db => readBoards(db));
  }

  listTasks(userId: string, orgId: string, boardId: string): Promise<Task[]> {
    return withOrg(this.pool, userId, orgId, db => readTasks(db, boardId));
  }

  listActivity(userId: string, orgId: string, boardId: string): Promise<ActivityItem[]> {
    return withOrg(this.pool, userId, orgId, db => readActivity(db, boardId));
  }

  boardChanges(userId: string, orgId: string, boardId: string): Promise<BoardChanges> {
    return withOrg(this.pool, userId, orgId, db => readBoardChanges(db, boardId));
  }

  createBoard(actor: Actor, input: BoardInput): Promise<Board> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const id = await insertBoard(db, actor, input);

      return requireBoard(db, id);
    });
  }

  createColumn(actor: Actor, boardId: string, input: ColumnInput): Promise<Column> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const id = await insertColumn(db, actor, boardId, input);

      return requireColumn(db, id);
    });
  }

  updateColumn(actor: Actor, columnId: string, patch: ColumnPatch): Promise<Column> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      await updateColumnRow(db, actor, columnId, patch);

      return requireColumn(db, columnId);
    });
  }

  deleteColumn(actor: Actor, columnId: string, moveToColumnId: string): Promise<void> {
    return withOrg(this.pool, actor.userId, actor.orgId, db => deleteColumnRow(db, actor, columnId, moveToColumnId));
  }

  createTask(actor: Actor, boardId: string, input: TaskCreateInput): Promise<Task> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const id = await insertTask(db, actor, boardId, input);

      return readTask(db, id);
    });
  }

  updateTask(actor: Actor, taskId: string, patch: TaskUpdateInput): Promise<Task> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      await updateTaskRow(db, actor, taskId, patch);

      return readTask(db, taskId);
    });
  }

  deleteTask(actor: Actor, taskId: string): Promise<void> {
    return withOrg(this.pool, actor.userId, actor.orgId, db => deleteTaskRow(db, actor, taskId));
  }

  addComment(actor: Actor, taskId: string, input: CommentInput): Promise<Comment> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const id = await insertComment(db, actor, taskId, input);
      const task = await readTask(db, taskId);

      return task.comments.find(c => c.id === id) ?? missingComment();
    });
  }

  addSubtask(actor: Actor, taskId: string, input: SubtaskInput): Promise<Subtask> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const id = await insertSubtask(db, actor, taskId, input);
      const task = await readTask(db, taskId);

      return task.subtasks.find(s => s.id === id) ?? missingSubtask();
    });
  }

  toggleSubtask(actor: Actor, taskId: string, subtaskId: string): Promise<Subtask> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { id, title, done } = await toggleSubtaskRow(db, actor, taskId, subtaskId);

      return { id, title, done };
    });
  }
}

async function requireBoard(db: PoolClient, boardId: string): Promise<Board> {
  const board = await readBoard(db, boardId);
  if (!board) {
    throw new BoardNotFoundError();
  }

  return board;
}

async function requireColumn(db: PoolClient, columnId: string): Promise<Column> {
  const column = await readColumn(db, columnId);
  if (!column) {
    throw new ColumnNotFoundError();
  }

  return column;
}

function missingComment(): never {
  throw new Error('A comment was written but could not be read back');
}

function missingSubtask(): never {
  throw new Error('A subtask was written but could not be read back');
}
