import type { FieldErrors } from '../actionState';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_NEW_PASSWORD = 12;

export type CredentialField = 'name' | 'email' | 'password' | 'currentPassword';
export type CredentialParsed<T> = { ok: true; value: T } | { ok: false; errors: FieldErrors<CredentialField> };

const text = (data: FormData, key: string): string => {
  const value = data.get(key);

  return typeof value === 'string' ? value : '';
};
const failed = (errors: FieldErrors<CredentialField>): boolean => Object.keys(errors).length > 0;

export interface SignInInput {
  email: string;
  password: string;
}
export interface SignUpInput extends SignInInput {
  name: string;
}

export function parseSignIn(data: FormData): CredentialParsed<SignInInput> {
  const email = text(data, 'email').trim();
  const password = text(data, 'password');
  const errors: FieldErrors<CredentialField> = {};
  if (!EMAIL.test(email)) {
    errors.email = 'Enter a valid email address.';
  }
  if (password.length < 1) {
    errors.password = 'Enter your password.';
  }

  return failed(errors) ? { ok: false, errors } : { ok: true, value: { email, password } };
}

export function parseSignUp(data: FormData): CredentialParsed<SignUpInput> {
  const name = text(data, 'name').trim();
  const email = text(data, 'email').trim();
  const password = text(data, 'password');
  const errors: FieldErrors<CredentialField> = {};
  if (!name) {
    errors.name = 'Tell us what to call you.';
  }
  if (!EMAIL.test(email)) {
    errors.email = 'Enter a valid email address.';
  }
  const weak = passwordProblem(password);
  if (weak) {
    errors.password = weak;
  }

  return failed(errors) ? { ok: false, errors } : { ok: true, value: { name, email, password } };
}

/** What is wrong with a password someone is choosing, or null when it will do. */
export const passwordProblem = (password: string): string | null =>
  password.length < MIN_NEW_PASSWORD ? `Use at least ${MIN_NEW_PASSWORD} characters.` : null;

export function parseEmail(data: FormData): CredentialParsed<{ email: string }> {
  const email = text(data, 'email').trim();

  return EMAIL.test(email)
    ? { ok: true, value: { email } }
    : { ok: false, errors: { email: 'Enter a valid email address.' } };
}

export function parseNewPassword(data: FormData): CredentialParsed<{ password: string }> {
  const password = text(data, 'password');
  const weak = passwordProblem(password);

  return weak ? { ok: false, errors: { password: weak } } : { ok: true, value: { password } };
}

export function parsePasswordChange(data: FormData): CredentialParsed<{ currentPassword: string; password: string }> {
  const currentPassword = text(data, 'currentPassword');
  const password = text(data, 'password');
  const errors: FieldErrors<CredentialField> = {};
  if (currentPassword.length < 1) {
    errors.currentPassword = 'Enter your current password.';
  }
  const weak = passwordProblem(password);
  if (weak) {
    errors.password = weak;
  }

  return failed(errors) ? { ok: false, errors } : { ok: true, value: { currentPassword, password } };
}
