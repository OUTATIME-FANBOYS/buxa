import type { User } from '@buxa/contracts';
import { AppShellProviders } from '@/components/components';
import { AccountMenu } from './AccountMenu';

/**
 * What a signed-in person sees when their access has ended or been removed and they have no camp left to open: the same words as
 * sign-in, and the account menu so they can sign out.
 */
export function AccessEnded({ user, message }: { user: User; message: string }) {
  return (
    <AppShellProviders>
      <main className="buxa:grid buxa:justify-items-center buxa:gap-[var(--s4)] buxa:p-[var(--s5)]">
        <p role="alert">{message}</p>
        <AccountMenu user={user} hasCamp={false} />
      </main>
    </AppShellProviders>
  );
}
