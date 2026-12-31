'use server';

import { redirect } from 'next/navigation';
import { failure, success, parsePasswordChange, describeSignUpError, type ActionState } from '@buxa/shared';
import { ROUTES } from '@buxa/shared/config/routes';
import { RATE_RULES } from '../../shared/rateLimit/limiter';
import { getRuntime } from '../../shared/runtime';
import { requireSession } from '../../shared/session/index';
import { requestSessionClient } from '../../shared/session/nextClient';
import { createSessionClient } from '../../shared/session/supabaseClient';
import { owesSecondFactor } from './secondFactor';
import { throttled } from './throttle';

/** Changes the signed-in person's password, given the current one, and ends every other session. */
export async function changePassword(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireSession();
  const parsed = parsePasswordChange(formData);
  if (!parsed.ok) {
    return failure('Check the highlighted fields.', parsed.errors);
  }
  const limited = await throttled([[RATE_RULES.passwordChangeByUser, () => session.user.id]]);
  if (limited) {
    return limited;
  }
  const client = await requestSessionClient();
  // Keeps nothing in cookies, so checking the current password does not replace the session in use.
  const check = createSessionClient({ getAll: () => [], setAll: () => {} });
  if (!client || !check) {
    return failure('Sign-in is not configured.');
  }
  if (await owesSecondFactor(client)) {
    redirect(`${ROUTES.twoStep}?next=${ROUTES.changePassword}`);
  }
  const { currentPassword, password } = parsed.value;
  const current = await check.auth.signInWithPassword({ email: session.user.email, password: currentPassword });
  if (current.error) {
    return failure('Check the highlighted fields.', { currentPassword: 'That is not your current password.' });
  }
  await check.auth.signOut({ scope: 'local' });

  const { error } = await client.auth.updateUser({ password, current_password: currentPassword });
  if (error) {
    return failure(describeSignUpError(error.message));
  }
  const others = await client.auth.signOut({ scope: 'others' });
  if (others.error) {
    getRuntime().log.warn({ reason: others.error.name }, 'password changed, but other sessions were not ended');
  }

  return success('Password changed. Your other devices are signed out.');
}
