'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { NewOrgInputSchema } from '@buxa/contracts';
import { ROUTES } from '@buxa/shared/config/routes';
import type { ActionState } from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import { RATE_RULES, enforceRateLimit } from '../../../shared/rateLimit/limiter';
import { getCurrentCamp, rememberCamp, requireSession } from '../../../shared/session';
import { expectedCampFailure } from './failures';
import { canCreateCamp } from '@buxa/domain';
import { failure, parseInput, text } from '@buxa/shared';

/**
 * Start a camp; the signed-in person becomes its owner and lands on it. The camp's zone is the browser's, sent by the form. A
 * missing or unknown zone is refused with a field message, so the camp never silently takes another zone.
 */
export async function createCampAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireSession();
  // Refused before any write. Owners and admins may create a camp; a person with no camp yet may create their first (see canCreateCamp).
  const camp = await getCurrentCamp(session);
  if (!canCreateCamp({ camp }, session.memberships.length > 0)) {
    return failure('Your role cannot do this.');
  }
  const parsed = parseInput(NewOrgInputSchema, {
    name: text(form, 'name'),
    slug: text(form, 'slug'),
    timezone: text(form, 'timezone'),
  });
  if (!parsed.ok) {
    return parsed.state;
  }

  let created;
  const runtime = getRuntime();
  try {
    await enforceRateLimit(runtime.rateLimiter, RATE_RULES.createCamp, session.user.id);
    created = await runtime.services.orgs.createCamp(session.user.id, parsed.data);
  } catch (error) {
    return expectedCampFailure(error, 'Could not create the camp.');
  }

  await rememberCamp(created.id);
  revalidatePath(ROUTES.camp, 'layout');
  redirect(ROUTES.camp); // throws; kept outside the try
}
