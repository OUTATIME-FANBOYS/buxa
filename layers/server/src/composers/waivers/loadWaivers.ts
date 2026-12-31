import { getRuntime } from '../../shared/runtime';
import { currentActor } from '../common/camp';
import { waiverOverview, type WaiverOverview } from '../../waivers/waivers';
import { can } from '@buxa/domain';

/** The staff Waivers page. Null when the reader may not see it (the page answers not-found). */
export async function loadWaivers(): Promise<WaiverOverview | null> {
  const actor = await currentActor();
  if (!actor || !can(actor, 'waivers:manage')) {
    return null;
  }

  return waiverOverview(getRuntime().pool, actor);
}
