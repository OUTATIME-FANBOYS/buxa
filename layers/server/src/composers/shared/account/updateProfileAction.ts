'use server';

import { revalidatePath } from 'next/cache';
import { ProfileInputSchema } from '@buxa/contracts';
import { ROUTES } from '@buxa/shared/config/routes';
import { failure, parseInput, success, type ActionState } from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import { requireSession } from '../../../shared/session';
import { requestSessionClient } from '../../../shared/session/nextClient';

/**
 * Saves the signed-in person's own first and last name to their account (the full name is rebuilt from them). The id always comes from the session, never from the input, so a
 * person can only ever change their own name. The camp area is re-rendered, so the greeting, the account menu and the team list
 * show the saved name straight away. The name is also written to the sign-in account (Supabase user metadata, which the verifier reads),
 * through the person's own session, so no service key is needed. If that write fails the name is still saved in the camp, and the
 * person is told to try again: saving again is safe.
 */
export async function updateProfileAction(input: { firstName: string; lastName?: string }): Promise<ActionState> {
  const session = await requireSession();
  const parsed = parseInput(ProfileInputSchema, { firstName: input.firstName ?? '', lastName: input.lastName ?? '' });
  if (!parsed.ok) {
    return parsed.state;
  }

  try {
    await getRuntime().repositories.users.updateName(session.user.id, parsed.data);
  } catch {
    return failure('Could not save your name. Try again.');
  }

  const fullName = [parsed.data.firstName, parsed.data.lastName].filter(Boolean).join(' ');
  const client = await requestSessionClient();
  // No client means Supabase is not configured here, so there is no sign-in account to keep in step.
  if (client) {
    const { error } = await client.auth.updateUser({ data: { name: fullName, full_name: fullName } });
    if (error) {
      return failure('Your name is saved in the camp, but your sign-in account did not update. Try again.');
    }
  }

  revalidatePath(ROUTES.camp, 'layout');

  return success('Profile saved');
}
