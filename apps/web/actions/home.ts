'use server';

import { redirect } from 'next/navigation';
import { landingFor, qualifyingHomes, type Home } from '@buxa/domain';
import { getSession } from '@buxa/server/shared/session/index';
import { homeFactsFor, landingContext, pathFor } from '@buxa/server/composers/shared/home/landingPath';
import { parseHome, rememberHome } from '@buxa/server/composers/shared/home/homePreference';
import { ROUTES } from '@/config/routes';

/**
 * Switches the person to another portal they qualify for, remembers the choice, and sends them to it. The server decides: a portal
 * the person does not qualify for (or a value that is not a portal at all) changes nothing, and they go to their usual landing page.
 * The landing page still applies the portal feature flags and the tasks:read gate.
 */
export async function switchHomeAction(home: Home): Promise<void> {
  const session = await getSession();
  if (!session) {
    redirect(ROUTES.signIn);
  }
  const chosen = parseHome(home);
  if (chosen !== null && qualifyingHomes(await homeFactsFor(session)).includes(chosen)) {
    await rememberHome(chosen);
  }
  // Read the facts after the cookie is written, so the landing follows the choice just made.
  redirect(pathFor(landingFor((await landingContext(session)).facts)));
}
