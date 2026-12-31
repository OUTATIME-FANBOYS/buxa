import type { Metadata } from 'next';
import { AuthPage, TwoStepForm } from '@/components/components/shared/auth';
import { loadTwoStep } from '@buxa/server/composers/auth/loadTwoStep';
import { twoStepNext } from '@buxa/server/composers/auth/twoStepNext';

export const metadata: Metadata = { title: 'Two-step sign-in' };

/** The second factor: the code at sign-in, or the first set-up for someone whose role needs one. */
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  const onward = twoStepNext(typeof next === 'string' ? next : null);
  const step = await loadTwoStep(onward);

  return (
    <AuthPage
      title={step === 'code' ? 'Enter your code' : 'Set up two-step sign-in'}
      lead={
        step === 'code'
          ? 'Open your authenticator app and enter the code for Buxa.'
          : 'Your role can see private records, so it needs a second step: a code from an authenticator app on your phone.'
      }
    >
      <TwoStepForm step={step} next={onward} />
    </AuthPage>
  );
}
