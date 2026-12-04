'use server';

import { revalidatePath } from 'next/cache';
import { isUuid } from '@buxa/domain';
import { ROUTES } from '@buxa/shared/config/routes';
import { failure, field, success, type ActionState } from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import { currentActor } from '../people/camp';
import { expectedFailure, NO_CAMP } from '../people/failures';

/** Delete one camp rule. Owner and admin only: the service checks scheduling:manage. */
export async function deleteRuleAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const actor = await currentActor();
  if (!actor) {
    return failure(NO_CAMP);
  }
  const ruleId = field(form, 'ruleId');
  if (!isUuid(ruleId)) {
    return failure('Rule not found.');
  }
  try {
    await getRuntime().services.scheduling.deleteRule(actor, ruleId);
  } catch (error) {
    return expectedFailure(error, 'Could not delete the rule.');
  }
  revalidatePath(ROUTES.resourceRules);

  return success('Rule deleted.');
}
