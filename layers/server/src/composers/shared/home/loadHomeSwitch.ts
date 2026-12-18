import { qualifyingHomes, resolveHome, type Home } from '@buxa/domain';
import type { Session } from '../../../shared/auth/session';
import { homeFactsFor } from './landingPath';

/** What the profile menu needs to offer a switch between portals: the portal in use, and every portal the person may use. */
export interface HomeSwitch {
  current: Home;
  /** Every home the person qualifies for, in HOME_ORDER. Always at least two when this is returned. */
  options: readonly Home[];
}

/** The portals this person can switch between, or null when they have only one (no menu item is shown then). */
export async function loadHomeSwitch(session: Session): Promise<HomeSwitch | null> {
  const facts = await homeFactsFor(session);
  const options = qualifyingHomes(facts);

  return options.length < 2 ? null : { current: resolveHome(facts), options };
}
