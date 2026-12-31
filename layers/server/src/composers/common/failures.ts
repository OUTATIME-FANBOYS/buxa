import { DATABASE_BUSY_MESSAGE, isDatabaseTimeout } from '@buxa/db';
import { isHttpError } from '../../shared/http/errors';
import { failure, type ActionState } from '@buxa/shared';

export const NO_CAMP = 'Choose a camp first.';
export const FORBIDDEN = 'Your role cannot do this.';

/** The answer when a form names something that is gone or was never there (a bad id, a deleted record): "That session no longer exists." */
export const gone = (thing: string): ActionState => failure(`That ${thing} no longer exists.`);

/**
 * Turns the failures a person can cause into a form state: 403 is a role that may not do this, other 4xx carry a message the service
 * wrote to be shown. A database timeout asks the person to try again. Anything else (a bug, the database being down) is
 * rethrown for the error boundary.
 */
export function expectedFailure(error: unknown, fallback: string): ActionState {
  if (isDatabaseTimeout(error)) {
    return failure(DATABASE_BUSY_MESSAGE);
  }
  if (!isHttpError(error) || error.statusCode >= 500) {
    throw error;
  }
  if (error.statusCode === 403) {
    return failure(FORBIDDEN);
  }

  return failure(error.message || fallback);
}
