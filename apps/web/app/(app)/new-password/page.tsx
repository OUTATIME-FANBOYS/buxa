import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthPage, NewPasswordForm } from '@/components/components/shared/auth';
import { getSession } from '@buxa/server/shared/session/index';
import { ROUTES } from '@/config/routes';

export const metadata: Metadata = { title: 'New password' };

/** Reached from a reset link. The action checks that again before it changes anything. */
export default async function Page() {
  if (!(await getSession())) {
    redirect(ROUTES.forgotPassword);
  }

  return (
    <AuthPage title="Choose a new password" lead="Saving it signs you out on your other devices.">
      <NewPasswordForm />
    </AuthPage>
  );
}
