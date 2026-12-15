'use server';

import { revalidatePath } from 'next/cache';
import { briefRefusal, isUuid, type AssignRole } from '@buxa/domain';
import { placementPath } from '@buxa/shared/config/routes';
import {
  assignInputsForm,
  chosenPersonIds,
  failure,
  field,
  ratioKey,
  refusedKey,
  RATIO_REFUSAL_KEY,
  success,
  type ActionState,
  type FieldErrors,
} from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import { currentActor } from '../../admin/people/camp';
import { expectedFailure, NO_CAMP } from '../../admin/people/failures';
import { NOT_PLACEABLE, placementPeople } from './placements';

/** One person the placement did not reach: their name, the full sentence (shown alone), and a short clause for a partial result. */
interface Refusal {
  personId: string;
  name: string;
  reason: string;
  message: string;
  brief: string;
}

/**
 * Places the chosen people in one group and room, one at a time. Each person's role comes from their record, not the form. Each
 * placement is checked on its own by the service (capacity, age, ratio, room use), and no transaction spans them: a person placed
 * before another is refused stays placed. The state names each refused person and the reason, and says how many were placed. A
 * ratio refusal also carries the ratio key, so the dialog asks an admin for the override reason.
 */
export async function assignAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const actor = await currentActor();
  if (!actor) {
    return failure(NO_CAMP);
  }
  const sessionId = field(form, 'sessionId');
  if (!isUuid(sessionId)) {
    return failure('That session no longer exists.');
  }
  const personIds = chosenPersonIds(form);

  const placed: string[] = [];
  const refused: Refusal[] = [];
  try {
    const people = await placementPeople(actor, personIds);
    const roles = new Map<string, AssignRole>();
    for (const personId of personIds) {
      const person = people.get(personId);
      if (person?.role) {
        roles.set(personId, person.role);
      } else {
        refused.push({
          personId,
          name: person?.name ?? 'A person',
          reason: 'role_missing',
          message: NOT_PLACEABLE,
          brief: 'they have no camper or staff role',
        });
      }
    }

    const parsed = assignInputsForm(form, roles);
    if (!parsed.ok) {
      return parsed.state;
    }
    for (const input of parsed.data) {
      const name = people.get(input.personId)?.name ?? 'A person';
      const outcome = await getRuntime().services.groups.assign(actor, input);
      if (outcome.ok) {
        placed.push(name);
      } else {
        refused.push({
          personId: input.personId,
          name,
          reason: outcome.failure.reason,
          message: outcome.failure.message,
          brief: outcome.failure.refusal
            ? briefRefusal(outcome.failure.refusal)
            : outcome.failure.message.replace(/\.$/, ''),
        });
      }
    }
  } catch (error) {
    return expectedFailure(error, 'Could not place this person.');
  } finally {
    if (placed.length > 0) {
      revalidatePath(placementPath(sessionId));
    }
  }

  if (refused.length === 0) {
    return success(placed.length === 1 ? `${placed[0]} is placed.` : `${placed.length} people are placed.`);
  }

  return failure(placementSummary(personIds.length, placed.length, refused), refusalErrors(refused));
}

/**
 * One person not placed reads as their full sentence. Otherwise a partial result says how many were placed, then each person not
 * placed and why: "Placed 2 of 3. Rhea could not be placed: below the minimum age."
 */
function placementSummary(total: number, placedCount: number, refused: readonly Refusal[]): string {
  const first = refused[0];
  if (total === 1 && first) {
    return first.message;
  }
  const head = placedCount > 0 ? [`Placed ${placedCount} of ${total}.`] : [];

  return [...head, ...refused.map(r => `${r.name} could not be placed: ${r.brief}.`)].join(' ');
}

/** Each person not placed under their own key, and the first ratio refusal under the key the dialog reads for the override. */
function refusalErrors(refused: readonly Refusal[]): FieldErrors {
  const errors: FieldErrors = {};
  for (const r of refused) {
    errors[refusedKey(r.personId)] = r.message;
    if (r.reason === 'ratio') {
      errors[ratioKey(r.personId)] = r.message;
      errors[RATIO_REFUSAL_KEY] ??= r.message;
    }
  }

  return errors;
}
