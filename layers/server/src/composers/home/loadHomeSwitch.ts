import { qualifyingHomes, resolveHome, type Home } from '@buxa/domain';
import { instructorPortalOn } from '@buxa/shared/config/features';
import { getRuntime } from '../../shared/runtime';
import type { Session } from '../../shared/auth/session';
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
  // A portal that is switched off would be not found, so it is not offered.
  const parentOn = getRuntime().config.parentPortal;
  const instructorOn = instructorPortalOn();
  const options = qualifyingHomes(facts).filter(home =>
    home === 'family' ? parentOn : home === 'teacher' ? instructorOn : true,
  );

  return options.length < 2 ? null : { current: resolveHome(facts), options };
}
