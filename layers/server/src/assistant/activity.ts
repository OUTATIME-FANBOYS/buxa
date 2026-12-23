import { ASSISTANT_DRAFT_TTL_MS } from './types';

/** How many entries the settings card and the activity page read. */
export const ACTIVITY_LIMIT = 1000;

/**
 * A proposal's row is written once and never changed, so where it stands is worked out here: another entry for the same draft means
 * the person dealt with it, and one left too long can no longer be applied.
 */
export function proposalResult(
  entry: { action: string; result: string; at: Date; followedUp: boolean },
  now = new Date(),
) {
  if (entry.action !== 'assistant.propose') {
    return entry.result;
  }
  if (entry.followedUp) {
    return 'reviewed';
  }

  return now.getTime() - entry.at.getTime() >= ASSISTANT_DRAFT_TTL_MS ? 'expired' : entry.result;
}

/** The audit actions the settings list shows. Reads are recorded too, and left out here: there is one per tool call. */
export const ACTIVITY_ACTIONS = [
  'assistant.propose',
  'assistant.apply',
  'assistant.create_session',
  'assistant.change',
  'assistant.confirm',
  'assistant.discard',
  'assistant.undo',
  'assistant.refuse',
  'assistant.settings',
  'assistant.kill_switch',
];
