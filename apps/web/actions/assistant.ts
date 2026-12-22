'use server';
import * as impl from '@buxa/server/composers/assistant/assistantActions';

// Server action wrappers for Ask Buxa. Client components import this module, never @buxa/server.

export async function assistantCapabilitiesAction(...args: Parameters<typeof impl.assistantCapabilitiesAction>) {
  return impl.assistantCapabilitiesAction(...args);
}

export async function askAssistantAction(...args: Parameters<typeof impl.askAssistantAction>) {
  return impl.askAssistantAction(...args);
}

export async function listChatsAction(...args: Parameters<typeof impl.listChatsAction>) {
  return impl.listChatsAction(...args);
}

export async function openChatAction(...args: Parameters<typeof impl.openChatAction>) {
  return impl.openChatAction(...args);
}

export async function deleteChatAction(...args: Parameters<typeof impl.deleteChatAction>) {
  return impl.deleteChatAction(...args);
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

export async function applyChangeAction(...args: Parameters<typeof impl.applyChangeAction>) {
  return impl.applyChangeAction(...args);
}

export async function discardChangeAction(...args: Parameters<typeof impl.discardChangeAction>) {
  return impl.discardChangeAction(...args);
}

export async function assistantStartAction(...args: Parameters<typeof impl.assistantStartAction>) {
  return impl.assistantStartAction(...args);
}

export async function undoChangeAction(...args: Parameters<typeof impl.undoChangeAction>) {
  return impl.undoChangeAction(...args);
}
