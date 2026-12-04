import type { Role as CampRole } from '@buxa/domain';
import type { BoardState, ColumnKind, Role, Task, User } from './types';
import { today } from '../dates';

/**
 * The kanban's own role for each camp role. The camp role is the rule (see libs/domain permissions):
 * staff may create, update, move and comment on tasks, which is the kanban's `member`; only owners and admins manage boards.
 */
const KANBAN_ROLE_FOR_CAMP: Record<CampRole, Role> = {
  owner: 'owner',
  admin: 'admin',
  staff: 'member',
  viewer: 'viewer',
};

/**
 * Everything the screens read from the board state: who I am, the boards I can see, the open one and its members. Pure, so it is
 * testable. The boards in the state are the ones the server returned, so a board the person may not see is not in it.
 * The camp role decides what the person may do (a viewer reads only).
 */
export function deriveView(s: BoardState, camp: CampRole | null, meId: string | null) {
  const me: User | null = s.people.find(u => u.id === meId) ?? null;
  const projects = s.projects;
  const project = projects.find(p => p.id === s.ui.boardId) ?? projects[0] ?? null;
  const userById = (id?: string | null) => s.people.find(u => u.id === id);
  const members = (project ? (s.members[project.id] ?? []) : []).map(m => ({
    userId: m.personId,
    role: m.role,
    user: userById(m.personId) ?? { id: m.personId, name: m.name },
  }));
  const myRole: Role = camp ? KANBAN_ROLE_FOR_CAMP[camp] : 'viewer';
  const kinds = new Map<string, ColumnKind>();
  s.projects.forEach(p => p.columns.forEach(c => kinds.set(p.id + ':' + c.id, c.kind)));
  const kindOf = (t: Task): ColumnKind => kinds.get(t.boardId + ':' + t.columnId) ?? 'open';
  const wsTasks = s.tasks.filter(t => projects.some(p => p.id === t.boardId));

  return {
    me,
    projects,
    project,
    members,
    myRole,
    readOnly: myRole === 'viewer',
    kindOf,
    wsTasks,
    userById,
    today: today(),
  };
}

export type DerivedView = ReturnType<typeof deriveView>;
