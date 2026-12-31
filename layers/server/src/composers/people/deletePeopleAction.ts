'use server';

import { revalidatePath } from 'next/cache';
import { isUuid } from '@buxa/domain';
import { ROUTES } from '@buxa/shared/config/routes';
import { getRuntime } from '../../shared/runtime';
import { currentActor } from '../common/camp';
import { TOO_MANY, withinBulkLimit } from '../common/listLimits';
import { isHttpError } from '../../shared/http/errors';

export interface PeopleDeletion {
  deleted: string[];
  /** Ids that were not deleted (not found, or refused by the owner rule). */
  refused: string[];
  /** Why, where the person should be told (a record blocks the delete). Each message once. */
  reasons: string[];
}

/** Delete one or more people (owner only). Each is a separate service call, so one refusal does not stop the rest. */
export async function deletePeopleAction(ids: readonly string[]): Promise<PeopleDeletion> {
  if (!withinBulkLimit(ids)) {
    return { deleted: [], refused: [], reasons: [TOO_MANY] };
  }
  const actor = await currentActor();
  const result: PeopleDeletion = { deleted: [], refused: [], reasons: [] };
  if (!actor) {
    return { deleted: [], refused: [...ids], reasons: [] };
  }
  for (const id of ids) {
    if (!isUuid(id)) {
      result.refused.push(id);
      continue;
    }
    try {
      await getRuntime().services.people.erase(actor, id);
      result.deleted.push(id);
    } catch (error) {
      if (!isHttpError(error)) {
        throw error;
      }
      result.refused.push(id);
      if (error.statusCode === 409 && !result.reasons.includes(error.message)) {
        result.reasons.push(error.message);
      }
    }
  }
  revalidatePath(ROUTES.people);

  return result;
}
