'use server';

import { redirect } from 'next/navigation';
import { failure, text, type ActionState } from '@buxa/shared';
import { ROUTES } from '@buxa/shared/config/routes';
import { RATE_RULES } from '../../shared/rateLimit/limiter';
import { getSession } from '../../shared/session/index';
import { requestSessionClient } from '../../shared/session/nextClient';
import { twoStepNext } from './twoStepNext';
import { throttled } from './throttle';

/** A new authenticator secret to show once, or why none could be made. */
export type Enrolment = { factorId: string; qr: string; secret: string } | { error: string } | null;

const CANNOT_ENROL = 'Could not start the set-up. Please try again.';

/**
 * Creates an authenticator secret for someone who must have a second factor and has none yet. Unfinished set-ups are dropped
 * first, so there is only ever one waiting.
 */
export async function startTwoStepEnrolment(): Promise<Enrolment> {
  const session = await getSession();
  const client = await requestSessionClient();
  if (!session?.secondStepRequired || !client) {
    return { error: CANNOT_ENROL };
  }
  const factors = await client.auth.mfa.listFactors();
  if (factors.error || factors.data.totp.length > 0) {
    return { error: CANNOT_ENROL };
  }
  for (const factor of factors.data.all) {
    await client.auth.mfa.unenroll({ factorId: factor.id });
  }
  const { data, error } = await client.auth.mfa.enroll({ factorType: 'totp', issuer: 'Buxa' });
  if (error) {
    return { error: CANNOT_ENROL };
  }

  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

/** Checks a six-digit code, which lifts the session to aal2. Finishes a set-up, or answers the challenge at sign-in. */
export async function verifyTwoStep(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getSession();
  const client = await requestSessionClient();
  if (!session || !client) {
    redirect(ROUTES.signIn);
  }
  const code = text(formData, 'code').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) {
    return failure('Check the highlighted fields.', { code: 'Enter the 6 digits from your app.' });
  }
  const limited = await throttled([[RATE_RULES.twoStepByUser, () => session.user.id]]);
  if (limited) {
    return limited;
  }
  // The factor id comes from the form only during set-up; the provider accepts only the signed-in person's own factors.
  const factorId = text(formData, 'factorId') || (await client.auth.mfa.listFactors()).data?.totp[0]?.id;
  const { error } = factorId
    ? await client.auth.mfa.challengeAndVerify({ factorId, code })
    : { error: new Error('no factor') };
  if (error) {
    return failure('Check the highlighted fields.', { code: 'That code did not work. Try the newest one.' });
  }
  redirect(twoStepNext(text(formData, 'next')));
}
