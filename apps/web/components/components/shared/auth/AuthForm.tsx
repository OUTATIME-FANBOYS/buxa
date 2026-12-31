'use client';

import { useActionState, useState } from 'react';
import { Button, HiddenField, TextField } from '@/components/atoms';
import { fieldError, idle, type ActionState } from '@buxa/shared';
import { signIn, signUp } from '@/actions/auth';
import Link from 'next/link';
import { ROUTES } from '@/config/routes';
import { FormMessage } from './FormMessage';

export type AuthMode = 'in' | 'up';

/**
 * The fields and button for one mode. Remounted when the mode changes, so a message from one mode never shows in the other.
 * `email` pre-fills the address (a teacher invite sends the person here with their email).
 */
export function AuthForm({ mode, next, email = '' }: { mode: AuthMode; next: string; email?: string }) {
  const isSignIn = mode === 'in';
  const [state, action, pending] = useActionState<ActionState, FormData>(isSignIn ? signIn : signUp, idle);
  const [values, setValues] = useState({ name: '', email, password: '' });
  const bind = (field: keyof typeof values) => ({
    name: field,
    value: values[field],
    onChange: (value: string) => setValues(previous => ({ ...previous, [field]: value })),
  });

  return (
    <form action={action} noValidate>
      {/* Where to go after signing in: an invite link, or the camp home. The server checks it again. */}
      <HiddenField name="next" value={next} />
      {!isSignIn && (
        <TextField label="Name" error={fieldError(state, 'name')} autoComplete="name" autoFocus {...bind('name')} />
      )}
      <TextField
        label="Email"
        type="email"
        error={fieldError(state, 'email')}
        autoComplete="email"
        autoFocus={isSignIn}
        {...bind('email')}
      />
      <TextField
        label="Password"
        type="password"
        error={fieldError(state, 'password')}
        autoComplete={isSignIn ? 'current-password' : 'new-password'}
        {...bind('password')}
      />
      {isSignIn && (
        <p className="muted">
          <Link href={ROUTES.forgotPassword} className="link">
            Forgot your password?
          </Link>
        </p>
      )}
      <FormMessage state={state} />
      <Button variant="primary" fullWidth type="submit" disabled={pending || state.status === 'success'}>
        {pending ? 'One moment…' : isSignIn ? 'Sign in' : 'Create account'}
      </Button>
    </form>
  );
}
