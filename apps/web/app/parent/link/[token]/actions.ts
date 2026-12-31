'use server';
import { notFound, redirect } from 'next/navigation';
import { ROUTES } from '@/config/routes';
import { getRuntime } from '@buxa/server/shared/runtime';
import { requireSession } from '@buxa/server/shared/session/index';
import { acceptGuardianLink } from '@buxa/server/guardian/guardianPortal';
import { parentLinkPath } from '@buxa/shared/invites/invitePath';

/** Links the signed-in account, on the visitor's say-so. The database checks the link and the account's email. */
export async function acceptFamilyLinkAction(token: string): Promise<void> {
  const runtime = getRuntime();
  if (!runtime.config.parentPortal) {
    notFound();
  }
  const session = await requireSession();

  let linked = false;
  try {
    linked = (await acceptGuardianLink(runtime.pool, session.user.id, token)) !== null;
  } catch {
    linked = false;
  }
  // A refused link shows its reason on the page it came from.
  redirect(linked ? ROUTES.parent : parentLinkPath(token));
}
