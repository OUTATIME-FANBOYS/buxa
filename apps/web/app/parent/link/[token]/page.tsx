import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Button } from '@/components/atoms';
import { ROUTES } from '@/config/routes';
import { getRuntime } from '@buxa/server/shared/runtime';
import { getOptionalSession } from '@buxa/server/shared/session/index';
import { previewGuardianLink } from '@buxa/server/guardian/guardianPortal';
import { parentLinkPath } from '@buxa/shared/invites/invitePath';
import { acceptFamilyLinkAction } from './actions';

export const metadata: Metadata = { title: 'Parent access' };

/**
 * A parent's one-time link, passed on by staff. A signed-out visitor signs in and comes back here. Opening the page changes
 * nothing: it names the camp and the account, and the link is used only when the visitor confirms.
 */
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  // The layout checks this too, but a page runs alongside its layout, so it checks for itself.
  if (!getRuntime().config.parentPortal) {
    notFound();
  }
  const { token } = await params;
  const session = await getOptionalSession();
  if (!session) {
    redirect(`${ROUTES.signIn}?next=${encodeURIComponent(parentLinkPath(token))}`);
  }
  const link = await previewGuardianLink(getRuntime().pool, session.user.id, token);

  return (
    <div className="parent-page">
      <section className="panel">
        {link === null ? (
          <>
            <h1>This link is no longer valid</h1>
            <p className="muted">Ask the camp for a new link.</p>
          </>
        ) : !link.emailMatches ? (
          <>
            <h1>This link is for another email address</h1>
            <p className="muted">
              You are signed in as {session.user.email}. Sign in with the address {link.campName} has for you, or ask
              the camp to check it.
            </p>
          </>
        ) : (
          <>
            <h1>See your children at {link.campName}</h1>
            <p className="muted">This connects your account, {session.user.email}, to your family.</p>
            <form action={acceptFamilyLinkAction.bind(null, token)}>
              <Button variant="primary" type="submit">
                Connect my account
              </Button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
