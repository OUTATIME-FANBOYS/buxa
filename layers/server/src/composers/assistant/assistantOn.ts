import type { Actor } from '@buxa/domain';
import { getRuntime } from '../../shared/runtime';

/** Whether this person has the assistant switched on, for the sidebar. A failure hides the entry and leaves the page working. */
export async function assistantOn(actor: Actor | null): Promise<boolean> {
  if (!actor) {
    return false;
  }

  return getRuntime()
    .services.assistant.capabilities(actor)
    .then(capabilities => capabilities.enabled)
    .catch(() => false);
}
