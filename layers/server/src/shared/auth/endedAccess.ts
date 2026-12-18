import { guardedCamps } from '../../guardian/guardianPortal';
import { getRuntime } from '../runtime';
import { openableCamps, type Session } from './session';

/**
 * What to tell a person who has just signed in with the right password but has nowhere to go because their access has ended, or null
 * when they can go on. They can go on with any open camp, or a family link (a guardian), or no ended access at all (a new account).
 * The wording does not promise a reason: the camp may have set an end date, and the owner can extend it.
 */
export async function endedAccessMessage(session: Session): Promise<string | null> {
  if (openableCamps(session).length > 0) {
    return null;
  }
  const { pool, repositories } = getRuntime();
  const ended = await repositories.users.endedMembershipsOf(session.user.id);
  if (ended.length === 0 || (await guardedCamps(pool, session.user.id)).length > 0) {
    return null;
  }

  return `Your access to ${ended[0]} has ended. Check with the camp owner whether you should still have access.`;
}
