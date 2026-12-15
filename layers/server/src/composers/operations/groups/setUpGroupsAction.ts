'use server';

import { revalidatePath } from 'next/cache';
import { isUuid } from '@buxa/domain';
import { groupsPath } from '@buxa/shared/config/routes';
import { failure, field, groupForm, success, type ActionState } from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import { currentActor } from '../../admin/people/camp';
import { expectedFailure, NO_CAMP } from '../../admin/people/failures';

/** The fields of one group row on the set-up form. Rows are posted as repeated fields, one value per row, in the same order. */
const ROW_FIELDS = ['name', 'capacity', 'ratioCampers', 'ageMin', 'ageMax'] as const;

/**
 * Creates the groups of a first-time set-up in one go. Every row is checked before anything is created, so a row with a problem
 * creates nothing and the form names the row. Creation then runs in order; if the service refuses a row partway through, the groups
 * already created stay and the message names them, so staff can finish the rest by hand. Every creation is audited by the service.
 */
export async function setUpGroupsAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const actor = await currentActor();
  if (!actor) {
    return failure(NO_CAMP);
  }
  const sessionId = field(form, 'sessionId');
  if (!isUuid(sessionId)) {
    return failure('That session no longer exists.');
  }

  const rowCount = form.getAll('name').length;
  if (rowCount === 0) {
    return failure('Add at least one group.');
  }

  const inputs = [];
  for (let index = 0; index < rowCount; index += 1) {
    const row = new FormData();
    for (const key of ROW_FIELDS) {
      const value = form.getAll(key)[index];
      row.set(key, typeof value === 'string' ? value : '');
    }
    const parsed = groupForm(row);
    if (!parsed.ok) {
      return failure(`Group ${index + 1}: ${firstProblem(parsed.state)}`);
    }
    inputs.push(parsed.data);
  }

  const created: string[] = [];
  try {
    const services = getRuntime().services.groups;
    for (const input of inputs) {
      const outcome = await services.createGroup(actor, sessionId, input);
      if (!outcome.ok) {
        const message = `Could not create ${input.name}: ${outcome.failure.message}`;
        revalidatePath(groupsPath(sessionId));

        return failure(created.length > 0 ? `${message} Created so far: ${created.join(', ')}.` : message);
      }
      created.push(input.name);
    }
  } catch (error) {
    revalidatePath(groupsPath(sessionId));

    return expectedFailure(error, 'Could not set up the groups.');
  }

  revalidatePath(groupsPath(sessionId));

  return success(created.length === 1 ? 'Created 1 group.' : `Created ${created.length} groups.`);
}

/** The first message a parsed form reports, for a row that could not be read. */
function firstProblem(state: ActionState): string {
  if (state.status !== 'error') {
    return 'Check this group.';
  }
  const first = state.fieldErrors ? Object.values(state.fieldErrors)[0] : undefined;

  return first ?? state.message ?? 'Check this group.';
}
