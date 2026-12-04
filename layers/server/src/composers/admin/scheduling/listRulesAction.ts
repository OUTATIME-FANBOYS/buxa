'use server';

import type { RuleRecord } from '@buxa/contracts';
import { currentActor } from '../people/camp';
import { loadRules } from './loadScheduling';

/** The camp rules, for a screen that loads them after the page. Empty when no camp is chosen. */
export async function listRulesAction(): Promise<RuleRecord[]> {
  const actor = await currentActor();

  return actor ? loadRules(actor) : [];
}
