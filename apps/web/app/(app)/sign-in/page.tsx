import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { publicEnv } from '@/config/env';
import { AuthHero } from '@/components/components/shared/auth';
import { NotConfigured } from '@/components/components/shared/auth';
import { SignInForm } from '@/components/components/shared/auth';
import { MAINTENANCE_PATH, isServiceRefused } from '@buxa/server/shared/availability';
import { getSession } from '@buxa/server/shared/session/index';
import { landingPath } from '@buxa/server/composers/home/landingPath';
import { explicitNext, safeNext } from '@buxa/shared/invites/invitePath';

export const metadata: Metadata = { title: 'Sign in' };

/**
 * The sign-in page. Someone who is already signed in goes straight on: to the invite they opened (`?next=/invite/<token>`) or to
 * their camp. The `next` value is accepted only as an invite path of this app. No email address is read from the address.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  if (!publicEnv.supabaseUrl || !publicEnv.supabasePublishableKey) {
    return <NotConfigured />;
  }
  if (await isServiceRefused()) {
    redirect(MAINTENANCE_PATH);
  }
  const { next } = await searchParams;
  const explicit = explicitNext(typeof next === 'string' ? next : null);
  const session = await getSession();
  if (session) {
    redirect(explicit ?? (await landingPath(session)));
  }
  const nextPath = safeNext(typeof next === 'string' ? next : null);

  return (
    <main className="auth">
      <AuthHero />
      <SignInForm next={nextPath} />
    </main>
  );
}
