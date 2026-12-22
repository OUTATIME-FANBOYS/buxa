import { failure, type ActionState } from '@buxa/shared';
import type { Failure } from '../../classes/outcome';

/** A refused series save as a form state. A refusal of the ages is named on the age fields; any other is the form's message. */
export function seriesFailure({ reason, message }: Failure): ActionState {
  return failure(message, reason === 'class_ages_outside_session' ? { ageRange: message } : undefined);
}
