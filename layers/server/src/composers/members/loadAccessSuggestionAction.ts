'use server';

import { getRuntime } from '../../shared/runtime';
import { currentActor } from '../common/camp';
import { isHttpError } from '../../shared/http/errors';
import { accessSuggestionFor, type AccessSuggestion } from './accessSuggestion';

/**
 * Asked after a person's roles were saved: should their login's access be raised to match? Returns the offer, or null. The member
 * list needs members:read, which only the people who may change access hold, so anyone else gets null without an error.
 */
export async function loadAccessSuggestionAction(personId: string): Promise<AccessSuggestion | null> {
  const actor = await currentActor();
  if (!actor) {
    return null;
  }
  try {
    const { members } = await getRuntime().services.orgs.listMembers(actor);

    return accessSuggestionFor(actor, members, personId);
  } catch (error) {
    if (isHttpError(error) && error.statusCode < 500) {
      return null;
    }
    throw error;
  }
}
