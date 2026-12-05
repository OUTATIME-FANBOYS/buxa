'use server';

import type { ActivityItem } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';
import type { Loaded } from '../classes/load';
import { loadKanban } from './loadKanban';

/** A board's activity, newest first. Needs tasks:read. */
export async function loadActivity(boardId: string): Promise<Loaded<ActivityItem[]>> {
  return loadKanban([boardId], actor => getRuntime().services.kanban.listActivity(actor, boardId));
}
