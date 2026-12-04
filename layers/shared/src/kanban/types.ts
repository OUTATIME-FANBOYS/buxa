/*
 * The staff board's types. The data types are the database contract (libs/contracts/src/kanban.ts): a screen shows what the server
 * returned, and never keeps its own copy of a board, column or task. What is here besides that is UI state (the filter, the view)
 * and the one derived shape the screens read.
 */
import type { ActivityItem, Board, CampPerson, Priority, ProjectMember, Task } from '@buxa/contracts';

export type {
  ActivityItem,
  Board,
  Column,
  ColumnKind,
  CampPerson,
  Comment,
  Priority,
  ProjectMember,
  Subtask,
  Task,
} from '@buxa/contracts';

/** A board is what the screens call a project: one set of columns, its tasks, and its members. */
export type Project = Board;
/** A camp person as the screens name them. */
export type User = CampPerson;

/** The signed-in person, as the verified session gives them. The screens never change it. */
export interface SessionIdentity {
  id: string;
  name: string;
  email: string;
}

/** The kanban's own role for a person on a board, derived from their camp role (see derive.ts). */
export type Role = 'owner' | 'admin' | 'member' | 'viewer';
export type Sort = 'manual' | 'created' | 'priority' | 'due';
export type DueFilter = 'any' | 'overdue' | 'today' | 'week' | 'none';
export type ViewKind = 'board' | 'list' | 'calendar' | 'timeline';
export type ThemePref = 'system' | 'light' | 'dark';

/** The board page's filter. Held in the screen, never saved: it is UI state. */
export interface Filter {
  q: string;
  priorities: Priority[];
  assignees: string[];
  columns: string[];
  due: DueFilter;
  sort: Sort;
  archived: boolean;
}

/** UI state only: which board is open and which view it shows. Nothing here is data. */
export interface UiState {
  boardId: string;
  view: ViewKind;
}

/**
 * What the screens read: the people, the boards the signed-in person can see (the server decides), the tasks, activity and members of
 * the boards loaded so far, and the UI state. Every item came from the server; nothing is persisted in the browser.
 */
export interface BoardState {
  people: User[];
  projects: Project[];
  tasks: Task[];
  activity: ActivityItem[];
  /** Members of each loaded board, keyed by board id. */
  members: Record<string, ProjectMember[]>;
  /** The boards whose tasks have been loaded, keyed by board id. */
  loaded: Record<string, true>;
  ui: UiState;
}

/** A task's history, read from the board's activity for that task (the server keeps one activity log per board). */
export interface HistoryEntry {
  id: string;
  at: string;
  actorId: string | null;
  text: string;
}

export const emptyBoardState = (ui: UiState = { boardId: '', view: 'board' }): BoardState => ({
  people: [],
  projects: [],
  tasks: [],
  activity: [],
  members: {},
  loaded: {},
  ui,
});
