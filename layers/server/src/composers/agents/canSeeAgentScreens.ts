import 'server-only';
import { holdsAction } from '@buxa/domain';
import { agentScreensOn } from '@buxa/shared/config/features';
import { getCurrentCamp, requireSession, toActor } from '../../shared/session/index';

/** The agent screens are for admins and owners, and only while the flag is on. */
export async function canSeeAgentScreens(): Promise<boolean> {
  if (!agentScreensOn()) {
    return false;
  }
  const session = await requireSession();
  const camp = await getCurrentCamp(session);

  return camp !== null && holdsAction(toActor(session, camp), 'org:update');
}
