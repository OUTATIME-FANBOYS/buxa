'use server';

import { revalidatePath } from 'next/cache';
import { parentLinkPath } from '@buxa/shared/invites/invitePath';
import { personPath } from '@buxa/shared/config/routes';
import { getRuntime } from '../../shared/runtime';
import { currentActor } from '../common/camp';
import { NO_CAMP } from '../common/failures';
import { requestOrigin } from '../invites/origin';
import { isHttpError } from '../../shared/http/errors';
import { cancelFamilyLink, createFamilyLink, unlinkFamilyLogin } from '../../guardian/familyLinks';

/** `link` is the raw family sign-in link: shown once, and never stored or logged. */
export type FamilyLinkResult =
  | { status: 'created'; link: string }
  | { status: 'cancelled' }
  | { status: 'unlinked' }
  | { status: 'error'; message: string };

const PORTAL_OFF: FamilyLinkResult = { status: 'error', message: 'The family portal is switched off.' };

export async function createFamilyLinkAction(personId: string): Promise<FamilyLinkResult> {
  const actor = await currentActor();
  if (!actor) {
    return { status: 'error', message: NO_CAMP };
  }
  const { pool, config } = getRuntime();
  // A link would lead to a page that is not found.
  if (!config.parentPortal) {
    return PORTAL_OFF;
  }
  try {
    const { token } = await createFamilyLink(pool, actor, personId);
    revalidatePath(personPath(personId));

    return { status: 'created', link: `${await requestOrigin()}${parentLinkPath(token)}` };
  } catch (error) {
    return failureFrom(error, 'Could not create the link. Try again.');
  }
}

/** Cancelling is allowed while the portal is off: it only takes access away. */
export async function cancelFamilyLinkAction(inviteId: string): Promise<FamilyLinkResult> {
  const actor = await currentActor();
  if (!actor) {
    return { status: 'error', message: NO_CAMP };
  }
  try {
    const personId = await cancelFamilyLink(getRuntime().pool, actor, inviteId);
    revalidatePath(personPath(personId));

    return { status: 'cancelled' };
  } catch (error) {
    return failureFrom(error, 'Could not cancel the link. Try again.');
  }
}

/** Allowed while the portal is off, like cancelling: it only takes access away. */
export async function unlinkFamilyLoginAction(personId: string): Promise<FamilyLinkResult> {
  const actor = await currentActor();
  if (!actor) {
    return { status: 'error', message: NO_CAMP };
  }
  try {
    await unlinkFamilyLogin(getRuntime().pool, actor, personId);
    revalidatePath(personPath(personId));

    return { status: 'unlinked' };
  } catch (error) {
    return failureFrom(error, 'Could not remove the sign-in. Try again.');
  }
}

function failureFrom(error: unknown, fallback: string): FamilyLinkResult {
  if (!isHttpError(error)) {
    throw error;
  }

  return { status: 'error', message: error.statusCode < 500 ? error.message : fallback };
}
