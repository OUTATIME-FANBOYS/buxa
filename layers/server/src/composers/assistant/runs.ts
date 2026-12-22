import { isUuid } from '@buxa/domain';
import { getRuntime } from '../../shared/runtime';
import { currentActor } from '../common/camp';

/**
 * A run's progress and its Stop, for the route the panel reads while an apply is under way. Server actions run one at a time, so
 * they cannot do this while the apply action is still working.
 */

export async function runProgress(draftId: string): Promise<Response> {
  const actor = await currentActor();
  const run = actor && isUuid(draftId) ? await getRuntime().services.assistant.changes.progress(actor, draftId) : null;

  return run ? Response.json({ run }) : new Response(null, { status: 404 });
}

export async function stopRun(request: Request, draftId: string): Promise<Response> {
  // Only this app's own pages may ask.
  if (request.headers.get('sec-fetch-site') !== 'same-origin') {
    return new Response(null, { status: 403 });
  }
  const actor = await currentActor();
  const stopped = actor && isUuid(draftId) ? await getRuntime().services.assistant.changes.stop(actor, draftId) : false;

  return Response.json({ stopped });
}
