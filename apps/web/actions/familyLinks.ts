'use server';
import {
  cancelFamilyLinkAction as cancelFamilyLinkActionImpl,
  createFamilyLinkAction as createFamilyLinkActionImpl,
  unlinkFamilyLoginAction as unlinkFamilyLoginActionImpl,
} from '@buxa/server/composers/guardian/familyLinkActions';

// Server action wrappers for the family sign-in link. Client components import this module, never @buxa/server.

export async function createFamilyLinkAction(...args: Parameters<typeof createFamilyLinkActionImpl>) {
  return createFamilyLinkActionImpl(...args);
}

export async function cancelFamilyLinkAction(...args: Parameters<typeof cancelFamilyLinkActionImpl>) {
  return cancelFamilyLinkActionImpl(...args);
}

export async function unlinkFamilyLoginAction(...args: Parameters<typeof unlinkFamilyLoginActionImpl>) {
  return unlinkFamilyLoginActionImpl(...args);
}
