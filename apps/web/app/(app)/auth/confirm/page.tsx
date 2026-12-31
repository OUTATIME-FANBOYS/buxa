import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthPage, ConfirmLinkForm } from '@/components/components/shared/auth';
import { ROUTES } from '@/config/routes';

export const metadata: Metadata = { title: 'Confirm' };

const one = (value: string | string[] | undefined): string => (typeof value === 'string' ? value : '');

/** Where the link in a password reset or sign-up email lands. Nothing happens until the button is pressed. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string | string[]; type?: string | string[] }>;
}) {
  const { token_hash: tokenHash, type } = await searchParams;
  const recovery = one(type) === 'recovery';

  return (
    <AuthPage
      title={recovery ? 'Reset your password' : 'Confirm your email'}
      lead={recovery ? 'Continue to choose a new password.' : 'Continue to finish creating your account.'}
    >
      <ConfirmLinkForm type={one(type)} tokenHash={one(tokenHash)} />
      <p className="auth-switch muted">
        <Link href={ROUTES.forgotPassword} className="link">
          Ask for a new link
        </Link>
      </p>
    </AuthPage>
  );
}
