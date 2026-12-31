'use server';
import { signIn as signInImpl } from '@buxa/server/composers/auth/signIn';
import { signUp as signUpImpl } from '@buxa/server/composers/auth/signUp';
import { signOut as signOutImpl } from '@buxa/server/composers/auth/signOut';
import { requestPasswordReset as requestPasswordResetImpl } from '@buxa/server/composers/auth/requestPasswordReset';
import { confirmEmailLink as confirmEmailLinkImpl } from '@buxa/server/composers/auth/confirmEmailLink';
import { setNewPassword as setNewPasswordImpl } from '@buxa/server/composers/auth/setNewPassword';
import { changePassword as changePasswordImpl } from '@buxa/server/composers/auth/changePassword';
import {
  startTwoStepEnrolment as startTwoStepEnrolmentImpl,
  verifyTwoStep as verifyTwoStepImpl,
} from '@buxa/server/composers/auth/twoStep';

// Server action wrappers for the auth screens. Client components import this module, never @buxa/server. Next.js allows only
// async functions to be exported from a 'use server' file, so each action is wrapped rather than re-exported.

export async function signIn(...args: Parameters<typeof signInImpl>) {
  return signInImpl(...args);
}

export async function signUp(...args: Parameters<typeof signUpImpl>) {
  return signUpImpl(...args);
}

export async function signOut(...args: Parameters<typeof signOutImpl>) {
  return signOutImpl(...args);
}

export async function requestPasswordReset(...args: Parameters<typeof requestPasswordResetImpl>) {
  return requestPasswordResetImpl(...args);
}

export async function confirmEmailLink(...args: Parameters<typeof confirmEmailLinkImpl>) {
  return confirmEmailLinkImpl(...args);
}

export async function setNewPassword(...args: Parameters<typeof setNewPasswordImpl>) {
  return setNewPasswordImpl(...args);
}

export async function changePassword(...args: Parameters<typeof changePasswordImpl>) {
  return changePasswordImpl(...args);
}

export async function startTwoStepEnrolment(...args: Parameters<typeof startTwoStepEnrolmentImpl>) {
  return startTwoStepEnrolmentImpl(...args);
}

export async function verifyTwoStep(...args: Parameters<typeof verifyTwoStepImpl>) {
  return verifyTwoStepImpl(...args);
}
