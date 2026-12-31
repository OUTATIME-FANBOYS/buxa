import type { Metadata } from 'next';
import Link from 'next/link';
import { ChangePasswordForm } from '@/components/components/shared/auth';
import { requireSession } from '@buxa/server/shared/session/index';
import { ROUTES } from '@/config/routes';

export const metadata: Metadata = { title: 'Change password' };

export default async function Page() {
  await requireSession();

  return (
    <div className="page settings-page">
      <header className="page-head">
        <div className="page-title">
          <h1>Change password</h1>
        </div>
      </header>
      <section className="panel settings-tile buxa:max-w-md" aria-label="Change password">
        <p className="muted">Changing it signs you out on your other devices.</p>
        <ChangePasswordForm />
      </section>
      <p>
        <Link href={ROUTES.account} className="link">
          Back to profile
        </Link>
      </p>
    </div>
  );
}
