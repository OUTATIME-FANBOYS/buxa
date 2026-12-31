'use server';

import { redirect } from 'next/navigation';
import { safeNext } from '@buxa/shared/invites/invitePath';
import { text } from '@buxa/shared';
import { failure, success, type ActionState } from '@buxa/shared';
import { isServiceRefused } from '../../shared/availability';
import { requestSessionClient } from '../../shared/session/nextClient';
import { RATE_RULES } from '../../shared/rateLimit/limiter';
import { throttled } from './throttle';
import { parseSignUp } from '@buxa/shared';
import { CONFIRM_EMAIL_MESSAGE, MAINTENANCE_MESSAGE, describeSignUpError, isAlreadyRegistered } from '@buxa/shared';

/**
 * Creates an account. When the address needs confirming the answer is the same for a new and an already-registered address,
 * so the form never reveals whether an email has an account: both get CONFIRM_EMAIL_MESSAGE as a success.
 */
export async function signUp(_previous: ActionState, formData: FormData): Promise<ActionState> {
  if (await isServiceRefused()) {
    return failure(MAINTENANCE_MESSAGE);
  }
  const parsed = parseSignUp(formData);
  if (!parsed.ok) {
    return failure('Check the highlighted fields.', parsed.errors);
  }

  const limited = await throttled([
    [RATE_RULES.signUpByAddress, address => address],
    [RATE_RULES.signUpByEmail, () => parsed.value.email.toLowerCase()],
  ]);
  if (limited) {
    return limited;
  }

  const client = await requestSessionClient();
  if (!client) {
    return failure('Sign-in is not configured.');
  }
  const { name, email, password } = parsed.value;
  const { data, error } = await client.auth.signUp({ email, password, options: { data: { name } } });
  if (error && isAlreadyRegistered(error.message)) {
    return success(CONFIRM_EMAIL_MESSAGE);
  }
  if (error) {
    return failure(describeSignUpError(error.message));
  }
  if (data.session) {
    redirect(safeNext(text(formData, 'next')));
  }

  return success(CONFIRM_EMAIL_MESSAGE);
}
