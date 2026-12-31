'use server';

import { redirect } from 'next/navigation';
import { failure, parseNewPassword, describeSignUpError, type ActionState } from '@buxa/shared';
import { ROUTES } from '@buxa/shared/config/routes';
import { getRuntime } from '../../shared/runtime';
import { getSession } from '../../shared/session/index';
import { requestSessionClient } from '../../shared/session/nextClient';
import { owesSecondFactor } from './secondFactor';

/** How long after following a reset link a password may be set without giving the old one. */
const RECOVERY_SECONDS = 15 * 60;

/**
 * Sets a new password after a reset link, and ends every other session. Only a session that has just proved control of the email
 * address may do this; anyone else changes their password on the account page, with the current one.
 */
export async function setNewPassword(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getSession();
  const client = await requestSessionClient();
  if (!session || !client) {
    redirect(ROUTES.forgotPassword);
  }
  if (session.secondStepRequired || (await owesSecondFactor(client))) {
    redirect(`${ROUTES.twoStep}?next=${ROUTES.newPassword}`);
  }
  const parsed = parseNewPassword(formData);
  if (!parsed.ok) {
    return failure('Check the highlighted fields.', parsed.errors);
  }
  const { data } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  const since = Date.now() / 1000 - RECOVERY_SECONDS;
  const recovering = (data?.currentAuthenticationMethods ?? []).some(
    m => typeof m !== 'string' && (m.method === 'recovery' || m.method === 'otp') && m.timestamp > since,
  );
  if (!recovering) {
    return failure('Ask for a new reset link, then choose your password straight away.');
  }
  const { error } = await client.auth.updateUser({ password: parsed.value.password });
  if (error) {
    return failure(describeSignUpError(error.message));
  }
  const others = await client.auth.signOut({ scope: 'others' });
  if (others.error) {
    getRuntime().log.warn({ reason: others.error.name }, 'password set, but other sessions were not ended');
  }
  redirect(ROUTES.camp);
}
