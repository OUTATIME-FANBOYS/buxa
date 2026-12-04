'use server';

import type { ProjectMember } from '@buxa/contracts';
import type { ActionOutcome } from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import type { Loaded } from '../classes/load';
import { loadKanban } from './loadKanban';
import { runKanbanAction } from './runKanbanAction';

// The members of a project (a board): who can see it. Adding and removing needs tasks:manage_board (admins and owners). The rules
// about the creator and the last member are in libs/domain/src/projects/membership.ts and surface as an `invalid` outcome.

/** The people on a project, creator first. Anyone who can see the project may read the list. */
export async function loadProjectMembers(boardId: string): Promise<Loaded<ProjectMember[]>> {
  return loadKanban([boardId], actor => getRuntime().services.kanban.listProjectMembers(actor, boardId));
}

/** Adds one camp person to a project. Only camp members can be added; outside people need the login split first (ADR 0003). */
export async function addProjectMemberAction(boardId: string, personId: string): Promise<ActionOutcome<ProjectMember>> {
  return runKanbanAction([boardId, personId], actor =>
    getRuntime().services.kanban.addProjectMember(actor, boardId, { personId }),
  );
}

/** Removes a person from a project. The creator and the last member are refused. */
export async function removeProjectMemberAction(boardId: string, personId: string): Promise<ActionOutcome<null>> {
  return runKanbanAction([boardId, personId], async actor => {
    await getRuntime().services.kanban.removeProjectMember(actor, boardId, personId);

    return null;
  });
}
