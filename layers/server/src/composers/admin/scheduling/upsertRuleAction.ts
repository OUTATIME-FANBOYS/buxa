'use server';

import { revalidatePath } from 'next/cache';
import { isUuid } from '@buxa/domain';
import { ROUTES } from '@buxa/shared/config/routes';
import { failure, field, ruleFormInput, success, type ActionState } from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import { currentActor } from '../people/camp';
import { expectedFailure, NO_CAMP } from '../people/failures';

/**
 * Create a camp rule, or change one when the form names its id (`ruleId`). Owner and admin only: the service checks
 * scheduling:manage. Times in the form are read in the camp's zone.
 */
export async function upsertRuleAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const actor = await currentActor();
  if (!actor) {
    return failure(NO_CAMP);
  }
  const ruleId = field(form, 'ruleId');
  if (ruleId !== '' && !isUuid(ruleId)) {
    return failure('Rule not found.');
  }
  const { timezone } = await getRuntime().services.orgs.getCamp(actor);
  const parsed = ruleFormInput(form, timezone);
  if (!parsed.ok) {
    return parsed.state;
  }
  try {
    await getRuntime().services.scheduling.upsertRule(actor, ruleId === '' ? null : ruleId, parsed.data);
  } catch (error) {
    return expectedFailure(error, 'Could not save the rule.');
  }
  revalidatePath(ROUTES.resourceRules);

  return success('Rule saved.');
}
