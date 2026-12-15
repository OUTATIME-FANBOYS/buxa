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
 *
 * Writes to one project also depend on its access level, as the database decides them (migration 0011, can_edit_project): a camp
 * admin or owner may change any project; anyone else needs 'edit' access on that project. `canEditProject` mirrors that rule so the
 * screens hide the controls a server refusal would block. It only hides; the server and the database still make the decision.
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
  const managesCamp = myRole === 'owner' || myRole === 'admin';
  const canEditProject = (boardId: string | null | undefined): boolean => {
    if (!camp || camp === 'viewer') {
      return false;
    }
    if (managesCamp) {
      return true;
    }
    const mine = boardId ? (s.members[boardId] ?? []).find(m => m.personId === meId) : undefined;

    return mine?.access === 'edit';
  };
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
    /** Whether the person may change the tasks of this project (a camp admin or owner, or edit access on it). */
    canEditProject,
    /** Whether the person may create, rename, or delete projects and their columns (tasks:manage_board: camp admin or owner). */
    canManageBoards: managesCamp,
    kindOf,
    wsTasks,
    userById,
    today: today(),
  };
}

export type DerivedView = ReturnType<typeof deriveView>;
