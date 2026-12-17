import { authorize, isInstructorView, type Actor } from '@buxa/domain';
import { getRuntime } from '../../../shared/runtime';

/**
 * The actor with its teaching flag and options attached. Only a viewer can be in the instructor view, so any other access level is
 * returned unchanged and costs no read. authorize() reads both from the actor; this is the one place they are loaded for a request.
 */
export async function withMemberOptions(actor: Actor): Promise<Actor>;
export async function withMemberOptions(actor: Actor | null): Promise<Actor | null>;
export async function withMemberOptions(actor: Actor | null): Promise<Actor | null> {
  if (!actor || actor.role !== 'viewer') {
    return actor;
  }
  const users = getRuntime().repositories.users;
  const instructor = await users.isInstructorIn(actor.userId, actor.orgId, actor.userId);
  const withTeaching = { ...actor, instructor };
  if (!isInstructorView(withTeaching)) {
    return withTeaching;
  }
  const options = await users.memberOptionsOf(actor.userId, actor.orgId, actor.userId);

  return { ...withTeaching, options };
}

/** Whether the actor is in the instructor view (for the sidebar). False with no actor, so a visitor without a camp sees none of it. */
export async function instructorViewOf(actor: Actor | null): Promise<boolean> {
  return actor !== null && isInstructorView(await withMemberOptions(actor));
}

/**
 * Whether a teacher in the instructor view has check-in (the instructor.check_in_out option), which gives the Students page and its list.
 * Takes an actor with its options loaded (withMemberOptions). The same check the Students service makes, for the sidebar.
 */
export function checkInAccessOf(actor: Actor | null): boolean {
  return (
    actor !== null &&
    isInstructorView(actor) &&
    authorize(actor, 'attendance:record', { orgId: actor.orgId, assignedToClass: true }).allow
  );
}
