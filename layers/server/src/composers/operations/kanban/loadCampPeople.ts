'use server';

import type { CampPerson } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';
import type { Loaded } from '../classes/load';
import { loadKanban } from './loadKanban';

/** Every camp member by name, for the assignee and member pickers. Needs tasks:read (every role, including a viewer). */
export async function loadCampPeople(): Promise<Loaded<CampPerson[]>> {
  return loadKanban([], actor => getRuntime().services.kanban.listCampPeople(actor));
}
