'use server';
import { createPoolAction as createPoolActionImpl } from '@buxa/server/composers/admin/scheduling/createPoolAction';
import { updatePoolAction as updatePoolActionImpl } from '@buxa/server/composers/admin/scheduling/updatePoolAction';
import { listPoolsAction as listPoolsActionImpl } from '@buxa/server/composers/admin/scheduling/listPoolsAction';
import { listRulesAction as listRulesActionImpl } from '@buxa/server/composers/admin/scheduling/listRulesAction';
import { upsertRuleAction as upsertRuleActionImpl } from '@buxa/server/composers/admin/scheduling/upsertRuleAction';
import { deleteRuleAction as deleteRuleActionImpl } from '@buxa/server/composers/admin/scheduling/deleteRuleAction';
import { createBookingAction as createBookingActionImpl } from '@buxa/server/composers/admin/scheduling/createBookingAction';
import { listBookingsAction as listBookingsActionImpl } from '@buxa/server/composers/admin/scheduling/listBookingsAction';
import { conflictReportAction as conflictReportActionImpl } from '@buxa/server/composers/admin/scheduling/conflictReportAction';

// Server action wrappers for the scheduling screens. Client components import this module, never @buxa/server. Next.js allows only
// async functions to be exported from a 'use server' file, so each action is wrapped rather than re-exported.

export async function createPoolAction(...args: Parameters<typeof createPoolActionImpl>) {
  return createPoolActionImpl(...args);
}

export async function updatePoolAction(...args: Parameters<typeof updatePoolActionImpl>) {
  return updatePoolActionImpl(...args);
}

export async function listPoolsAction() {
  return listPoolsActionImpl();
}

export async function listRulesAction() {
  return listRulesActionImpl();
}

export async function upsertRuleAction(...args: Parameters<typeof upsertRuleActionImpl>) {
  return upsertRuleActionImpl(...args);
}

export async function deleteRuleAction(...args: Parameters<typeof deleteRuleActionImpl>) {
  return deleteRuleActionImpl(...args);
}

export async function createBookingAction(...args: Parameters<typeof createBookingActionImpl>) {
  return createBookingActionImpl(...args);
}

export async function listBookingsAction(...args: Parameters<typeof listBookingsActionImpl>) {
  return listBookingsActionImpl(...args);
}

export async function conflictReportAction(...args: Parameters<typeof conflictReportActionImpl>) {
  return conflictReportActionImpl(...args);
}
