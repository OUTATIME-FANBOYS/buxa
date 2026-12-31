'use server';
import { publishWaiverAction as publishWaiverActionImpl } from '@buxa/server/composers/waivers/publishWaiverAction';

// Server action wrapper for the Waivers page. Components import this module, never @buxa/server.

export async function publishWaiverAction(...args: Parameters<typeof publishWaiverActionImpl>) {
  return publishWaiverActionImpl(...args);
}
