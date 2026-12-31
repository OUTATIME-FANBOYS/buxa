'use client';

import { useActionState, useState } from 'react';
import { Button, HiddenField, TextField } from '@/components/atoms';
import { MIN_NEW_PASSWORD, fieldError, idle, type ActionState } from '@buxa/shared';
import { changePassword, confirmEmailLink, requestPasswordReset, setNewPassword } from '@/actions/auth';
import { FormMessage } from './FormMessage';

const NEW_PASSWORD_HINT = `At least ${MIN_NEW_PASSWORD} characters.`;

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(requestPasswordReset, idle);
  const [email, setEmail] = useState('');

  return (
    <form action={action} noValidate>
      <TextField
        label="Email"
        type="email"
        name="email"
        value={email}
        onChange={setEmail}
        error={fieldError(state, 'email')}
        autoComplete="email"
        autoFocus
      />
      <FormMessage state={state} />
      <Button variant="primary" fullWidth type="submit" disabled={pending || state.status === 'success'}>
        {pending ? 'One moment…' : 'Send the link'}
      </Button>
    </form>
  );
}

export function ConfirmLinkForm({ type, tokenHash }: { type: string; tokenHash: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(confirmEmailLink, idle);

  return (
    <form action={action}>
      <HiddenField name="type" value={type} />
      <HiddenField name="token_hash" value={tokenHash} />
      <FormMessage state={state} />
      <Button variant="primary" fullWidth type="submit" disabled={pending}>
        {pending ? 'One moment…' : 'Continue'}
      </Button>
    </form>
  );
}

export function NewPasswordForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(setNewPassword, idle);
  const [password, setPassword] = useState('');

  return (
    <form action={action} noValidate>
      <TextField
        label="New password"
        type="password"
        name="password"
        value={password}
        onChange={setPassword}
        hint={NEW_PASSWORD_HINT}
        error={fieldError(state, 'password')}
        autoComplete="new-password"
        autoFocus
      />
      <FormMessage state={state} />
      <Button variant="primary" fullWidth type="submit" disabled={pending}>
        {pending ? 'One moment…' : 'Save password'}
      </Button>
    </form>
  );
}

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(changePassword, idle);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');

  return (
    <form action={action} noValidate className="buxa:grid buxa:gap-4">
      <TextField
        label="Current password"
        type="password"
        name="currentPassword"
        value={current}
        onChange={setCurrent}
        error={fieldError(state, 'currentPassword')}
        autoComplete="current-password"
      />
      <TextField
        label="New password"
        type="password"
        name="password"
        value={password}
        onChange={setPassword}
        hint={NEW_PASSWORD_HINT}
        error={fieldError(state, 'password')}
        autoComplete="new-password"
      />
      <FormMessage state={state} />
      <Button variant="primary" type="submit" disabled={pending}>
        {pending ? 'One moment…' : 'Change password'}
      </Button>
    </form>
  );
}
