'use server';

import type { Resource } from '@buxa/contracts';
import { currentActor } from '../people/camp';
import { loadPools } from './loadScheduling';

/** The resources (pools) in this camp, for a screen that loads them after the page. Empty when no camp is chosen. */
export async function listPoolsAction(): Promise<Resource[]> {
  const actor = await currentActor();

  return actor ? loadPools(actor) : [];
}
