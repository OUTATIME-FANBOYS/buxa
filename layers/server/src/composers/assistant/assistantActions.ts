'use server';

import type { PageContext } from '../../assistant/pageContext';
import type { StartPage } from '../../assistant/startScreen';

import { revalidatePath } from 'next/cache';
import { ROUTES } from '@buxa/shared/config/routes';
import { isUuid, type Actor } from '@buxa/domain';
import type { PlanInput } from '@buxa/contracts';
import { getRuntime } from '../../shared/runtime';
import { logError } from '../../shared/log';
import { RATE_RULES } from '../../shared/rateLimit/limiter';
import type { SendResult } from '../../assistant/chatService';
import type { ConfirmPlanOutcome, SimpleOutcome } from '../../assistant/planService';
import { getCurrentCamp, requireSession } from '../../shared/session';
import { campClock } from '../attendance/campActor';
import { currentActor } from '../common/camp';
import { NO_CAMP } from '../common/failures';

/** What the Ask Buxa panel calls. Each one takes the signed-in person as the actor; the service checks what they may do. */

const assistant = () => getRuntime().services.assistant;

const FAILED = 'Something went wrong. Nothing was changed.';

/** Runs a panel call for the signed-in person, turning an unexpected error into a refusal the panel can show. */
async function forActor<T>(run: (actor: Actor) => Promise<T>): Promise<T | { kind: 'refused'; message: string }> {
  const actor = await currentActor();
  if (!actor) {
    return { kind: 'refused', message: NO_CAMP };
  }
  try {
    return await run(actor);
  } catch (error) {
    getRuntime().log.error({ err: error }, 'assistant action failed');

    return { kind: 'refused', message: FAILED };
  }
}

export async function assistantCapabilitiesAction() {
  const actor = await currentActor();

  if (!actor) {
    return null;
  }
  // Opening the panel also clears the person's own expired chats. A failure here must not stop the panel.
  await assistant()
    .chats.tidy(actor)
    .catch(error => logError('assistant: clearing expired chats failed', error));

  return { ...(await assistant().capabilities(actor)), role: actor.role };
}

export async function askAssistantAction(
  request: string,
  chatId: string | null,
  page?: PageContext,
): Promise<SendResult> {
  const chat = chatId && isUuid(chatId) ? chatId : null;
  const sent = await forActor(async actor => {
    const rate = await getRuntime().rateLimiter.hit(RATE_RULES.assistantAskByUser, actor.userId);
    if (!rate.allowed) {
      return { kind: 'refused' as const, message: 'Too many questions just now. Try again in a few minutes.' };
    }
    const { clockFormat } = await campClock(actor);

    // Only the two ids, whatever else the caller sends.
    const viewing = { sessionId: page?.sessionId, boardId: page?.boardId };

    return assistant().chats.send(actor, chat, String(request).slice(0, 4000), clockFormat, viewing);
  });

  return 'outcome' in sent ? sent : { chatId: chat, outcome: sent, superseded: [] };
}

export async function listChatsAction() {
  const actor = await currentActor();

  return actor ? assistant().chats.list(actor) : [];
}

export async function openChatAction(chatId: string) {
  const actor = await currentActor();

  return actor && isUuid(chatId) ? assistant().chats.open(actor, chatId) : null;
}

export async function deleteChatAction(chatId: string): Promise<boolean> {
  const actor = await currentActor();

  return actor && isUuid(chatId) ? assistant().chats.remove(actor, chatId) : false;
}

export async function confirmPlanAction(draftId: string, edited: PlanInput): Promise<ConfirmPlanOutcome> {
  if (!isUuid(draftId)) {
    return { kind: 'not_found' };
  }
  const outcome = await forActor(actor => assistant().plans.confirm(actor, draftId, edited));
  if (outcome.kind === 'created') {
    revalidatePath(ROUTES.sessions);
  }

  return outcome;
}

export async function discardPlanAction(draftId: string): Promise<SimpleOutcome> {
  return isUuid(draftId) ? forActor(actor => assistant().plans.discard(actor, draftId)) : { kind: 'not_found' };
}

export async function undoPlanAction(draftId: string): Promise<SimpleOutcome> {
  if (!isUuid(draftId)) {
    return { kind: 'not_found' };
  }
  const outcome = await forActor(actor => assistant().plans.undo(actor, draftId));
  if (outcome.kind === 'done') {
    revalidatePath(ROUTES.sessions);
  }

  return outcome;
}

export async function setAssistantAction(input: {
  enabled?: boolean;
  roles?: { admins: boolean; teachers: boolean };
  switches?: Record<string, boolean>;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const actor = await currentActor();
  if (!actor) {
    return { ok: false, message: NO_CAMP };
  }
  try {
    if (input.enabled !== undefined) {
      await assistant().setEnabled(actor, input.enabled === true);
    }
    if (input.switches) {
      await assistant().setSwitches(actor, input.switches);
    }
    if (input.roles) {
      await assistant().setRoles(actor, {
        admins: input.roles.admins === true,
        teachers: input.roles.teachers === true,
      });
    }
  } catch (error) {
    getRuntime().log.error({ err: error }, 'assistant setting failed');

    return { ok: false, message: 'Could not save the setting.' };
  }
  revalidatePath(ROUTES.assistant);

  return { ok: true };
}

/** Applies the ticked items of a proposal. Only a button on the person's screen calls this. */
export async function applyChangeAction(draftId: string, keys: string[], answer?: { key: string; choice: string }) {
  const actor = await currentActor();
  if (!actor || !isUuid(draftId) || !Array.isArray(keys)) {
    return { kind: 'refused' as const, message: 'That proposal was not found.' };
  }
  const { clockFormat } = await campClock(actor);

  const reply = answer ? { key: String(answer.key), choice: String(answer.choice) } : undefined;

  return assistant().changes.apply(actor, draftId, keys.map(String).slice(0, 100), clockFormat, reply);
}

export async function discardChangeAction(draftId: string): Promise<boolean> {
  const actor = await currentActor();

  return actor && isUuid(draftId) ? assistant().changes.discard(actor, draftId) : false;
}

export async function assistantStartAction(page?: StartPage) {
  const session = await requireSession();
  const camp = await getCurrentCamp(session);
  const actor = await currentActor();
  if (!actor || !camp) {
    return null;
  }
  const { clockFormat } = await campClock(actor);
  const start = await assistant().start(actor, clockFormat, page);

  return start && { ...start, campName: camp.name, firstName: session.user.name.trim().split(/\s+/)[0] ?? '' };
}

export async function undoChangeAction(draftId: string) {
  const actor = await currentActor();
  if (!actor || !isUuid(draftId)) {
    return { kind: 'refused' as const, message: 'There is nothing to undo.' };
  }
  const { clockFormat } = await campClock(actor);

  return assistant().changes.undo(actor, draftId, clockFormat);
}
