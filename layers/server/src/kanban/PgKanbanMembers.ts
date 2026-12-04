import type { PoolClient } from 'pg';
import type { Actor } from '@buxa/domain';
import type { ProjectMember } from '@buxa/contracts';
import {
  canAddProjectMember,
  canRemoveProjectMember,
  canSetProjectAccess,
  initialProjectMembers,
  type ProjectAccess,
  type ProjectMember as DomainMember,
} from '@buxa/domain';
import { BoardNotFoundError, KanbanValidationError, ProjectMemberRefusedError } from './errors';
import { readBoard } from './PgKanbanReads';
import { logActivity } from './PgKanbanWrites';

/*
 * Project membership writes and reads (migration 0007). Each write runs in the caller's withOrg transaction, so row-level security applies:
 * only admins and owners can insert or delete a membership row, and a project the caller cannot see reads as not found. The rules about
 * who may be added or removed are the pure functions in libs/domain/src/projects/membership.ts; they run here, under a per-project
 * advisory lock, so two changes at once cannot leave a project with no members.
 */

const FOREIGN_KEY_VIOLATION = '23503';

interface MemberRow {
  person_id: string;
  name: string;
  role: ProjectMember['role'];
  access: ProjectMember['access'];
  added_at: Date;
}

const toMember = (row: MemberRow): ProjectMember => ({
  personId: row.person_id,
  name: row.name,
  role: row.role,
  access: row.access,
  addedAt: row.added_at.toISOString(),
});

/** The members of a project, creator first, then in the order they were added. Empty when the project is not visible. */
export async function readMembers(db: PoolClient, boardId: string): Promise<ProjectMember[]> {
  const { rows } = await db.query<MemberRow>(
    `SELECT pm.person_id, u.name, pm.role, pm.added_at
       FROM project_members pm
       JOIN users u ON u.id = pm.person_id
      WHERE pm.board_id = $1
      ORDER BY (pm.role = 'creator') DESC, pm.added_at, pm.person_id`,
    [boardId],
  );

  return rows.map(toMember);
}

/**
 * Writes the people picked for a new project, after insertBoard has written the creator's row. The picked people are the members
 * other than the creator (domain rule). Runs as its own statement so the creator row is visible to the policy that checks it. A picked
 * person who is not in the camp fails the foreign key, which is reported as a validation error; nothing is written.
 */
export async function insertPickedMembers(
  db: PoolClient,
  actor: Actor,
  boardId: string,
  pickedIds: readonly string[],
): Promise<void> {
  const picked = initialProjectMembers(actor.userId, pickedIds).filter(m => m.role === 'member');
  if (picked.length === 0) {
    return;
  }
  try {
    await db.query(
      `INSERT INTO project_members (org_id, board_id, person_id, role, added_by)
       SELECT $1, $2, d.person_id, d.role, $3
         FROM unnest($4::uuid[], $5::text[]) AS d(person_id, role)`,
      [actor.orgId, boardId, actor.userId, picked.map(m => m.personId), picked.map(m => m.role)],
    );
  } catch (error) {
    throw toCampError(error);
  }
}

/** Adds one camp person to a project, after the domain rule allows it. */
export async function addMemberRow(
  db: PoolClient,
  actor: Actor,
  boardId: string,
  personId: string,
): Promise<ProjectMember> {
  await lockProjectMembers(db, boardId);
  const current = await requireVisibleMembers(db, boardId);
  const decision = canAddProjectMember(current, personId);
  if (!decision.allow) {
    throw new ProjectMemberRefusedError(decision.reason);
  }
  try {
    await db.query(
      `INSERT INTO project_members (org_id, board_id, person_id, role, added_by, added_at)
       VALUES ($1, $2, $3, 'member', $4, clock_timestamp())`,
      [actor.orgId, boardId, personId, actor.userId],
    );
  } catch (error) {
    throw toCampError(error);
  }
  const added = (await readMembers(db, boardId)).find(m => m.personId === personId);
  if (!added) {
    throw new Error('A member was added but could not be read back');
  }
  await logActivity(db, actor, boardId, { verb: 'added to project', detail: added.name });

  return added;
}

/** Removes one member, after the domain rule allows it (not the creator, not the last member). */
export async function removeMemberRow(db: PoolClient, actor: Actor, boardId: string, personId: string): Promise<void> {
  await lockProjectMembers(db, boardId);
  const current = await requireVisibleMembers(db, boardId);
  const decision = canRemoveProjectMember(current, personId);
  if (!decision.allow) {
    throw new ProjectMemberRefusedError(decision.reason);
  }
  const name = await nameOf(db, personId);
  await db.query(`DELETE FROM project_members WHERE board_id = $1 AND person_id = $2`, [boardId, personId]);
  await logActivity(db, actor, boardId, { verb: 'removed from project', detail: name });
}

/**
 * Changes one member's access. The creator's cannot change, and a member's access is set only when it differs (an unchanged value
 * writes nothing and logs nothing). Row-level security allows this to an admin or owner who can see the project (migration 0012).
 */
export async function setMemberAccessRow(
  db: PoolClient,
  actor: Actor,
  boardId: string,
  personId: string,
  access: ProjectAccess,
): Promise<void> {
  await lockProjectMembers(db, boardId);
  const current = await requireVisibleMembers(db, boardId);
  const decision = canSetProjectAccess(current, personId);
  if (!decision.allow) {
    throw new ProjectMemberRefusedError(decision.reason);
  }
  const before = current.find(m => m.personId === personId)?.access;
  if (before === access) {
    return;
  }
  const name = await nameOf(db, personId);
  await db.query(`UPDATE project_members SET access = $3 WHERE board_id = $1 AND person_id = $2`, [
    boardId,
    personId,
    access,
  ]);
  await logActivity(db, actor, boardId, { verb: 'changed access on project', detail: `${name}: ${access}` });
}

/** Serialises membership changes on one project for the rest of the transaction. */
async function lockProjectMembers(db: PoolClient, boardId: string): Promise<void> {
  await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`kanban-project-members:${boardId}`]);
}

/** The project's current members, or BoardNotFoundError when the project is missing or not visible to the caller. */
async function requireVisibleMembers(db: PoolClient, boardId: string): Promise<DomainMember[]> {
  const board = await readBoard(db, boardId);
  if (!board) {
    throw new BoardNotFoundError();
  }
  const rows = await db.query<{ person_id: string; role: DomainMember['role']; access: ProjectAccess }>(
    `SELECT person_id, role, access FROM project_members WHERE board_id = $1`,
    [boardId],
  );

  return rows.rows.map(r => ({ personId: r.person_id, role: r.role, access: r.access }));
}

async function nameOf(db: PoolClient, personId: string): Promise<string> {
  const { rows } = await db.query<{ name: string }>(`SELECT name FROM users WHERE id = $1`, [personId]);

  return rows[0]?.name ?? '';
}

function toCampError(error: unknown): unknown {
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === FOREIGN_KEY_VIOLATION) {
    return new KanbanValidationError('Only people in this camp can be added to a project.');
  }

  return error;
}
