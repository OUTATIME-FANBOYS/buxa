import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthPage, ForgotPasswordForm, NotConfigured } from '@/components/components/shared/auth';
import { publicEnv } from '@/config/env';
import { ROUTES } from '@/config/routes';

export const metadata: Metadata = { title: 'Reset password' };

export default function Page() {
  if (!publicEnv.supabaseUrl || !publicEnv.supabasePublishableKey) {
    return <NotConfigured />;
  }

  return (
    <AuthPage title="Reset your password" lead="We will email you a link to choose a new one.">
      <ForgotPasswordForm />
      <p className="auth-switch muted">
        <Link href={ROUTES.signIn} className="link">
          Back to sign in
        </Link>
      </p>
    </AuthPage>
  );
}
