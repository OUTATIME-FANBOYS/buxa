'use server';

import { failure, success, parseEmail, MAINTENANCE_MESSAGE, RESET_SENT_MESSAGE, type ActionState } from '@buxa/shared';
import { isServiceRefused } from '../../shared/availability';
import { RATE_RULES } from '../../shared/rateLimit/limiter';
import { getRuntime } from '../../shared/runtime';
import { requestSessionClient } from '../../shared/session/nextClient';
import { throttled } from './throttle';

/** Emails a link to choose a new password. The answer is the same whether or not the address has an account. */
export async function requestPasswordReset(_previous: ActionState, formData: FormData): Promise<ActionState> {
  if (await isServiceRefused()) {
    return failure(MAINTENANCE_MESSAGE);
  }
  const parsed = parseEmail(formData);
  if (!parsed.ok) {
    return failure('Check the highlighted fields.', parsed.errors);
  }
  const email = parsed.value.email.toLowerCase();
  const limited = await throttled([
    [RATE_RULES.resetByAddress, address => address],
    [RATE_RULES.resetByEmail, () => email],
  ]);
  if (limited) {
    return limited;
  }
  const client = await requestSessionClient();
  if (!client) {
    return failure('Sign-in is not configured.');
  }
  const { error } = await client.auth.resetPasswordForEmail(email);
  if (error) {
    getRuntime().log.warn({ reason: error.name }, 'could not send a password reset email');
  }

  return success(RESET_SENT_MESSAGE);
}
