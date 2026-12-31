import 'server-only';
import { can, type Actor } from '@buxa/domain';
import { getRuntime } from '../../shared/runtime';
import { familyLinkState, type FamilyLinkState } from '../../guardian/familyLinks';

/** The family sign-in panel's data, or null when the reader may not manage links or the family portal is switched off. */
export async function loadFamilyLink(actor: Actor, personId: string): Promise<FamilyLinkState | null> {
  if (!can(actor, 'people:authorise_pickup')) {
    return null;
  }
  const { pool, config } = getRuntime();

  return config.parentPortal ? familyLinkState(pool, actor, personId) : null;
}
