'use server';
import * as impl from '@buxa/server/composers/assistant/assistantActions';

// Server action wrappers for Ask Buxa. Client components import this module, never @buxa/server.

export async function assistantCapabilitiesAction(...args: Parameters<typeof impl.assistantCapabilitiesAction>) {
  return impl.assistantCapabilitiesAction(...args);
}

export async function askAssistantAction(...args: Parameters<typeof impl.askAssistantAction>) {
  return impl.askAssistantAction(...args);
}

export async function confirmPlanAction(...args: Parameters<typeof impl.confirmPlanAction>) {
  return impl.confirmPlanAction(...args);
}

export async function discardPlanAction(...args: Parameters<typeof impl.discardPlanAction>) {
  return impl.discardPlanAction(...args);
}

export async function undoPlanAction(...args: Parameters<typeof impl.undoPlanAction>) {
  return impl.undoPlanAction(...args);
}

export async function setAssistantAction(...args: Parameters<typeof impl.setAssistantAction>) {
  return impl.setAssistantAction(...args);
}
