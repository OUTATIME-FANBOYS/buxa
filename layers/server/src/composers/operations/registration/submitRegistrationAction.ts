'use server';

import { revalidatePath } from 'next/cache';
import { isUuid } from '@buxa/domain';
import type { PlacementLine } from '@buxa/contracts';
import { registrationFormPath } from '@buxa/shared/config/routes';
import { failure, field, registrationSubmissionFromForm, success, type ActionState } from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import { currentActor } from '../../admin/people/camp';
import { NO_CAMP } from '../../admin/people/failures';
import { registrationFailure } from './failures';
import { documentFilesOf } from './uploads';

/**
 * Records a family's registration on a published form. The posted answers are not trusted: the service checks them against the
 * version the form was published with, and checks the sessions against the form's session set.
 */
export async function submitRegistrationAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const actor = await currentActor();
  if (!actor) {
    return failure(NO_CAMP);
  }
  const formId = field(form, 'formId');
  if (!isUuid(formId)) {
    return failure('That form no longer exists.');
  }

  let placements: PlacementLine[] = [];
  try {
    const documents = await documentFilesOf(form);
    const outcome = await getRuntime().services.registration.submit(
      actor,
      formId,
      registrationSubmissionFromForm(form),
      documents,
    );
    placements = outcome.placements;
  } catch (error) {
    return registrationFailure(error, 'Could not record the registration.');
  }

  revalidatePath(registrationFormPath(formId));

  return success(confirmationMessage(placements));
}

/** One sentence per child and session: where they were placed, or the waitlist they joined. Nothing is charged yet. */
export function confirmationMessage(placements: readonly PlacementLine[]): string {
  const lines = placements.map(line => {
    if (line.kind === 'placed') {
      return `${line.childName} is placed in ${line.className} (${line.sessionName}).`;
    }
    if (line.kind === 'waitlisted') {
      return `${line.childName} is on the waitlist for ${line.className} (${line.sessionName}).`;
    }

    return line.message ?? `${line.childName} could not be placed in ${line.sessionName}.`;
  });

  return ['Registration recorded.', ...lines, 'Nothing has been charged: payments come in a later phase.'].join(' ');
}
