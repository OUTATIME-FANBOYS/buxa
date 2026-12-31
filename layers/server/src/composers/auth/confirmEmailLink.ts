'use server';

import { redirect } from 'next/navigation';
import { failure, text, LINK_USED_MESSAGE, MAINTENANCE_MESSAGE, type ActionState } from '@buxa/shared';
import { ROUTES } from '@buxa/shared/config/routes';
import { isServiceRefused } from '../../shared/availability';
import { RATE_RULES } from '../../shared/rateLimit/limiter';
import { requestSessionClient } from '../../shared/session/nextClient';
import { throttled } from './throttle';

/**
 * Spends the one-time token from a password reset or sign-up confirmation email. It runs only when the person presses the button,
 * never on opening the page, so a mail scanner that follows links does not use the token up.
 */
export async function confirmEmailLink(_previous: ActionState, formData: FormData): Promise<ActionState> {
  if (await isServiceRefused()) {
    return failure(MAINTENANCE_MESSAGE);
  }
  const type = text(formData, 'type');
  const tokenHash = text(formData, 'token_hash');
  if ((type !== 'recovery' && type !== 'email') || !tokenHash || tokenHash.length > 200) {
    return failure(LINK_USED_MESSAGE);
  }
  const limited = await throttled([[RATE_RULES.emailLinkByAddress, address => address]]);
  if (limited) {
    return limited;
  }
  const client = await requestSessionClient();
  if (!client) {
    return failure('Sign-in is not configured.');
  }
  const { error } = await client.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) {
    return failure(LINK_USED_MESSAGE);
  }
  redirect(type === 'recovery' ? ROUTES.newPassword : ROUTES.camp);
}
