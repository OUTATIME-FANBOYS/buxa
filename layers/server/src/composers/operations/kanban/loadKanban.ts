import 'server-only';
import { isUuid, type Actor } from '@buxa/domain';
import { guarded, type Loaded } from '../classes/load';
import { currentActor } from '../../admin/people/camp';

/**
 * Runs one staff board read for the signed-in person's camp, and turns a 403 or 404 into a result the board can show. No camp, or an
 * id in the path that is not a UUID, is not-found (the same answer as a page with no camp).
 */
export async function loadKanban<T>(ids: readonly string[], read: (actor: Actor) => Promise<T>): Promise<Loaded<T>> {
  if (!ids.every(isUuid)) {
    return { ok: false, reason: 'not-found' };
  }
  const actor = await currentActor();
  if (!actor) {
    return { ok: false, reason: 'not-found' };
  }

  return guarded(() => read(actor));
}
