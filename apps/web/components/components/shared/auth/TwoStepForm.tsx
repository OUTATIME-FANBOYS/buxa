'use client';

import { useActionState, useState, useTransition } from 'react';
import { Button, HiddenField, TextField } from '@/components/atoms';
import { fieldError, idle, type ActionState } from '@buxa/shared';
import { signOut, startTwoStepEnrolment, verifyTwoStep } from '@/actions/auth';
import { FormMessage } from './FormMessage';

type Enrolment = Awaited<ReturnType<typeof startTwoStepEnrolment>>;

/** The six-digit code. During a set-up it follows the picture to scan; at sign-in it is the whole form. */
function CodeForm({ next, factorId, submit }: { next: string; factorId?: string; submit: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(verifyTwoStep, idle);
  const [code, setCode] = useState('');

  return (
    <form action={action} noValidate>
      <HiddenField name="next" value={next} />
      {factorId && <HiddenField name="factorId" value={factorId} />}
      <TextField
        label="6-digit code"
        name="code"
        value={code}
        onChange={setCode}
        error={fieldError(state, 'code')}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        autoFocus
      />
      {!fieldError(state, 'code') && <FormMessage state={state} />}
      <Button variant="primary" fullWidth type="submit" disabled={pending}>
        {pending ? 'One moment…' : submit}
      </Button>
    </form>
  );
}

function Enrol({ next }: { next: string }) {
  const [enrolment, setEnrolment] = useState<Enrolment>(null);
  const [starting, start] = useTransition();

  if (!enrolment || 'error' in enrolment) {
    return (
      <>
        {enrolment && (
          <p className="field-error" role="alert">
            {enrolment.error}
          </p>
        )}
        <Button
          variant="primary"
          fullWidth
          disabled={starting}
          onClick={() => start(async () => setEnrolment(await startTwoStepEnrolment()))}
        >
          {starting ? 'One moment…' : 'Show the code to scan'}
        </Button>
      </>
    );
  }

  return (
    <>
      {/* White behind the picture in both themes, so cameras can read it. */}
      <img
        src={enrolment.qr}
        alt="QR code to scan with your authenticator app"
        width={200}
        height={200}
        className="buxa:justify-self-center buxa:rounded-lg buxa:bg-white buxa:p-2"
      />
      <p className="muted">
        Cannot scan it? Type this key into the app: <code className="buxa:break-all">{enrolment.secret}</code>
      </p>
      <CodeForm next={next} factorId={enrolment.factorId} submit="Turn on two-step sign-in" />
    </>
  );
}

export function TwoStepForm({ step, next }: { step: 'code' | 'enrol'; next: string }) {
  return (
    <>
      {step === 'code' ? <CodeForm next={next} submit="Verify" /> : <Enrol next={next} />}
      <form action={signOut} className="auth-switch">
        <Button variant="ghost" size="sm" className="link" type="submit">
          Sign out
        </Button>
      </form>
    </>
  );
}
