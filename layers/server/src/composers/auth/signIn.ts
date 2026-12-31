'use server';

import { redirect } from 'next/navigation';
import { explicitNext } from '@buxa/shared/invites/invitePath';
import { text } from '@buxa/shared';
import { failure, type ActionState } from '@buxa/shared';
import { isServiceRefused } from '../../shared/availability';
import { endSession } from '../../shared/session/endSession';
import { requestSessionClient } from '../../shared/session/nextClient';
import { parseSignIn } from '@buxa/shared';
import { MAINTENANCE_MESSAGE, describeSignInError } from '@buxa/shared';
import { getSession } from '../../shared/session/index';
import { landingPath } from '../home/landingPath';
import { endedAccessMessage } from '../../shared/auth/endedAccess';

/** Signs in with email and password. The session lands in HttpOnly cookies; the browser never sees a token. */
export async function signIn(_previous: ActionState, formData: FormData): Promise<ActionState> {
  if (await isServiceRefused()) {
    return failure(MAINTENANCE_MESSAGE);
  }
  const parsed = parseSignIn(formData);
  if (!parsed.ok) {
    return failure('Check the highlighted fields.', parsed.errors);
  }

  const client = await requestSessionClient();
  if (!client) {
    return failure('Sign-in is not configured.');
  }
  const { error } = await client.auth.signInWithPassword(parsed.value);
  if (error) {
    return failure(describeSignInError(error.message));
  }
  // An invite or parent link sends the person back to it after sign-in. Without one, they go to their home (docs/plans/portals.md).
  const next = explicitNext(text(formData, 'next'));
  const session = await getSession();
  // A right password with no camp left to open, because the access ended: say so here, and end the session, so the person is not
  // let into a camp area that cannot load. An invite link is exempt: accepting it can be what gives them access again.
  const ended = next === null && session !== null ? await endedAccessMessage(session) : null;
  if (ended !== null) {
    await endSession(client);

    return failure(ended);
  }
  redirect(next ?? (await landingPath(session)));
}
