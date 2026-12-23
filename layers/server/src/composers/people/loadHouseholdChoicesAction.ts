'use server';

import { can } from '@buxa/domain';
import { toHouseholdChoices, type HouseholdChoice } from '@buxa/shared';
import { currentActor } from '../common/camp';
import { loadHouseholdList } from './loadPersonPage';

/**
 * The camp's households for the Add person and Edit person pop-ups, loaded when a pop-up opens rather than with the People page.
 * Empty for an actor who may not add or edit people (the pop-ups are not offered to them).
 */
export async function loadHouseholdChoicesAction(): Promise<HouseholdChoice[]> {
  const actor = await currentActor();
  if (!actor || !(can(actor, 'people:create') || can(actor, 'people:update'))) {
    return [];
  }

  return toHouseholdChoices(await loadHouseholdList(actor));
}
