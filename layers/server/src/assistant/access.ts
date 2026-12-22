import { ACTIONS, can, isInstructorView, type Action, type Actor } from '@buxa/domain';
import type { ClassService } from '../classes/ClassService';
import type { KanbanService } from '../kanban/KanbanService';

/**
 * What a person can see right now, as a list of grants: the read permissions they hold (child details among them), whether child
 * data may reach the model at all, and how far the reads reach (the whole camp, or only their own classes and boards). A saved reply
 * keeps the grants it was written under, and is sent to the model or shown again only while the person still holds every one of them.
 */

const READ_GRANTS: readonly Action[] = ACTIONS.filter(action => action.includes(':read'));
const CAMP_WIDE = 'scope:camp';
const SCOPED = /^(class|board):/;

export async function accessOf(
  actor: Actor,
  deps: { classes: ClassService; kanban: KanbanService; childData: boolean },
): Promise<string[]> {
  const grants: string[] = READ_GRANTS.filter(action => can(actor, action, { assignedToClass: true }));
  if (deps.childData) {
    grants.push('child-data');
  }
  if (!isInstructorView(actor)) {
    return [...grants, CAMP_WIDE];
  }
  const sessions = await deps.classes.listSessions(actor);
  for (const session of sessions.ok ? sessions.value : []) {
    const listed = await deps.classes.listClasses(actor, session.id);
    const series = new Set((listed.ok ? listed.value : []).map(item => item.seriesId));
    grants.push(...[...series].map(id => `class:${id}`));
  }
  if (grants.includes('tasks:read')) {
    grants.push(...(await deps.kanban.listBoards(actor)).map(board => `board:${board.id}`));
  }

  return grants;
}

/** True while every grant held then is held now. A reply saved with no record of its grants is treated as out of reach. */
export function stillAllowed(then: readonly string[] | undefined, now: readonly string[]): boolean {
  const held = new Set(now);

  return then?.every(grant => held.has(grant) || (SCOPED.test(grant) && held.has(CAMP_WIDE))) === true;
}
