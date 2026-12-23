import { ACTIONS, can, canSeeProject, isInstructorView, type Action, type Actor } from '@buxa/domain';
import type { ClassService } from '../classes/ClassService';
import type { KanbanService } from '../kanban/KanbanService';
import { AREAS, AREA_OPERATIONS, isOn, type Area, type Switches } from './switches';

/**
 * What a person can see right now, as a list of grants: the read permissions they hold (child details among them), whether child
 * data may reach the model at all, and how far the reads reach: every class or only their own, and every board or only the projects
 * they belong to. A saved reply
 * keeps the grants it was written under, and is sent to the model or shown again only while the person still holds every one of them.
 */

const READ_GRANTS: readonly Action[] = ACTIONS.filter(action => action.includes(':read'));
const ALL_CLASSES = 'scope:classes';
const ALL_BOARDS = 'scope:boards';
/** A grant for one class or board is still held by someone who now reaches all of them. */
const covers = (held: ReadonlySet<string>, grant: string) =>
  (grant.startsWith('class:') && held.has(ALL_CLASSES)) || (grant.startsWith('board:') && held.has(ALL_BOARDS));

export async function accessOf(
  actor: Actor,
  deps: { classes: ClassService; kanban: KanbanService; childData: boolean },
): Promise<string[]> {
  const grants: string[] = READ_GRANTS.filter(action => can(actor, action, { assignedToClass: true }));
  if (deps.childData) {
    grants.push('child-data');
  }
  if (!isInstructorView(actor)) {
    grants.push(ALL_CLASSES);
  } else {
    const sessions = await deps.classes.listSessions(actor);
    for (const session of sessions.ok ? sessions.value : []) {
      const listed = await deps.classes.listClasses(actor, session.id);
      const series = new Set((listed.ok ? listed.value : []).map(item => item.seriesId));
      grants.push(...[...series].map(id => `class:${id}`));
    }
  }
  // Admins and owners see every project; anyone else only the ones they are a member of (the database enforces it).
  if (canSeeProject(actor, false)) {
    grants.push(ALL_BOARDS);
  } else if (grants.includes('tasks:read')) {
    grants.push(...(await deps.kanban.listBoards(actor)).map(board => `board:${board.id}`));
  }

  return grants;
}

/*
 * The camp's switches as grants. A reply depends on the areas it used: an answer on reading them, a draft or proposal on the area
 * not being switched off altogether, so a camp that only lets the assistant create keeps its cards.
 */
export const readGrant = (area: Area): string => `area-read:${area}`;
export const useGrant = (area: Area): string => `area:${area}`;
export const isAreaGrant = (grant: string): boolean => grant.startsWith('area-read:') || grant.startsWith('area:');

export function areaGrants(switches: Switches): string[] {
  return AREAS.flatMap(area => [
    ...(isOn(switches, area, 'read') ? [readGrant(area)] : []),
    ...(AREA_OPERATIONS[area].some(operation => isOn(switches, area, operation)) ? [useGrant(area)] : []),
  ]);
}

/** True while every grant held then is held now. A reply saved with no record of its grants is treated as out of reach. */
export function stillAllowed(then: readonly string[] | undefined, now: readonly string[]): boolean {
  const held = new Set(now);

  return then?.every(grant => held.has(grant) || covers(held, grant)) === true;
}
