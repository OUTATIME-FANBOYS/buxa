import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ROUTES } from '@/config/routes';
import { getRuntime } from '@buxa/server/shared/runtime';
import { getOptionalSession } from '@buxa/server/shared/session/index';
import { acceptGuardianLink } from '@buxa/server/guardian/guardianPortal';
import { parentLinkPath } from '@buxa/shared/invites/invitePath';

export const metadata: Metadata = { title: 'Parent access' };

/**
 * A parent's one-time link, passed on by staff. A signed-out visitor signs in and comes back here. A signed-in visitor is linked to
 * the guardian's person row once; after that the portal shows the children of their households.
 */
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const session = await getOptionalSession();
  if (!session) {
    redirect(`${ROUTES.signIn}?next=${encodeURIComponent(parentLinkPath(token))}`);
  }

  let linked = false;
  try {
    linked = (await acceptGuardianLink(getRuntime().pool, session.user.id, token)) !== null;
  } catch {
    linked = false;
  }
  if (linked) {
    redirect('/parent');
  }

  return (
    <div className="parent-page">
      <section className="panel">
        <h1>This link is no longer valid</h1>
        <p className="muted">Ask the camp for a new link.</p>
      </section>
    </div>
  );
}
