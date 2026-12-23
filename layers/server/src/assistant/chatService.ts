import type { Actor } from '@buxa/domain';
import type { ClockFormat } from '@buxa/domain';
import { stillAllowed } from './access';
import type { PageContext } from './pageContext';
import type { ChangeState } from './changeService';
import type { PlanState } from './planService';
import type { AssistantOutcome } from './AssistantService';
import type { HistoryItem } from './requestBuilder';
import {
  ASSISTANT_CHAT_RETENTION_DAYS,
  ASSISTANT_HISTORY_LIMIT,
  type AssistantCaller,
  type ChatStore,
  type ChatSummary,
  type DraftStore,
  type StoredMessage,
} from './types';

/**
 * Saved chats, and the memory that makes a follow-up work. Every read and write is for the signed-in person only. A follow-up that
 * drafts again replaces the chat's earlier pending draft; confirming still happens only from the screen's button.
 */

export interface SendResult {
  /** The chat this went into, or null when nothing was saved. */
  chatId: string | null;
  outcome: AssistantOutcome;
  /** Drafts of this chat that the new one replaced. */
  superseded: string[];
}

export type ChatEntry =
  | Exclude<StoredMessage, { kind: 'plan' | 'change' }>
  | ({ from: 'assistant'; kind: 'change'; draftId: string } & ChangeState)
  | { from: 'assistant'; kind: 'hidden' }
  | ({ from: 'assistant'; kind: 'plan'; draftId: string } & PlanState);

export interface ChatService {
  send(
    actor: Actor,
    chatId: string | null,
    request: string,
    clockFormat?: ClockFormat,
    page?: PageContext,
  ): Promise<SendResult>;
  list(actor: Actor): Promise<ChatSummary[]>;
  open(actor: Actor, chatId: string): Promise<ChatEntry[] | null>;
  remove(actor: Actor, chatId: string): Promise<boolean>;
  /** Deletes the person's own expired chats and old request text. Run when they open the panel; the database job does the rest. */
  tidy(actor: Actor): Promise<void>;
}

export interface ChatServiceDeps {
  chats: ChatStore;
  drafts: DraftStore;
  ask: (
    actor: Actor,
    request: string,
    options: { clockFormat?: ClockFormat; history: HistoryItem[]; page?: PageContext },
  ) => Promise<AssistantOutcome>;
  plans: {
    state(actor: Actor, draftId: string): Promise<PlanState>;
    supersede(actor: Actor, draftId: string): Promise<boolean>;
  };
  changes: {
    state(actor: Actor, draftId: string): Promise<ChangeState>;
    supersede(actor: Actor, draftId: string): Promise<boolean>;
  };
  /** The person's grants now, and whether the assistant is on for them. */
  access: (actor: Actor) => Promise<{ enabled: boolean; grants: string[] }>;
  now: () => Date;
  newId: () => string;
}

const TITLE_LENGTH = 60;

export function createChatService(deps: ChatServiceDeps): ChatService {
  const caller = (actor: Actor): AssistantCaller => ({ userId: actor.userId, orgId: actor.orgId });
  const since = () => new Date(deps.now().getTime() - ASSISTANT_CHAT_RETENTION_DAYS * 24 * 60 * 60 * 1000);

  /** One saved message as the model will read it, before names and phone numbers are withheld. */
  async function toHistory(actor: Actor, message: StoredMessage): Promise<HistoryItem> {
    if (message.from === 'you') {
      return { from: 'you', text: message.text };
    }
    if (message.kind === 'change') {
      // The tool and where it stands, with no labels: they can name children.
      const draft = await deps.drafts.find(caller(actor), message.draftId);
      const status = draft ? (draft.status === 'confirmed' ? 'applied' : draft.status) : 'gone';

      return {
        from: 'assistant',
        text: `I proposed changes with ${draft?.tool ?? 'a change tool'} (${status === 'pending' ? 'not applied yet' : status}).`,
      };
    }
    if (message.kind !== 'plan') {
      return { from: 'assistant', text: message.kind === 'answer' ? message.text : message.message };
    }
    const draft = await deps.drafts.find(caller(actor), message.draftId);
    if (!draft) {
      return { from: 'assistant', text: 'I drafted a session. The draft is no longer available.' };
    }
    const status = draft.status === 'confirmed' || draft.status === 'changed' ? 'created' : draft.status;

    return {
      from: 'assistant',
      text: `I drafted a session (${status === 'pending' ? 'not created yet' : status}). session.propose arguments: ${JSON.stringify(draft.args)}`,
    };
  }

  /** What to save for an outcome: nothing, one reply, or one per draft. */
  const repliesOf = (outcome: AssistantOutcome): StoredMessage[] => {
    switch (outcome.kind) {
      case 'answer':
        return [
          {
            from: 'assistant',
            kind: 'answer',
            text: outcome.text,
            read: [...new Set(outcome.results.map(result => result.tool))],
          },
        ];
      case 'plan':
        return [{ from: 'assistant', kind: 'plan', draftId: outcome.plan.draftId }];
      case 'plans':
        return [
          ...outcome.plans.map(plan => ({ from: 'assistant' as const, kind: 'plan' as const, draftId: plan.draftId })),
          ...outcome.problems.map(message => ({ from: 'assistant' as const, kind: 'refused' as const, message })),
        ];
      case 'change':
        return [{ from: 'assistant', kind: 'change', draftId: outcome.change.draftId }];
      case 'refused':
        return [{ from: 'assistant', kind: 'refused', message: outcome.message }];
      default:
        // Turned off, no model, or nothing to do: there is no conversation to keep.
        return [];
    }
  };

  const sessionNameOf = (args: Record<string, unknown> | undefined): string =>
    typeof args?.name === 'string' ? args.name.trim().toLowerCase() : '';

  /**
   * Closes what a new proposal replaces. A changed set of changes replaces the earlier ones. A session draft replaces the pending
   * draft of the same name, so correcting one of several leaves the others; a single draft following a single one replaces it
   * even when the name changed.
   */
  async function replace(actor: Actor, saved: StoredMessage[], outcome: AssistantOutcome): Promise<string[]> {
    const plans = outcome.kind === 'plan' ? [outcome.plan] : outcome.kind === 'plans' ? outcome.plans : [];
    if (plans.length === 0 && outcome.kind !== 'change') {
      return [];
    }
    const pending: Array<{ kind: 'plan' | 'change'; draftId: string; name: string }> = [];
    for (const message of saved) {
      if (message.from !== 'assistant' || (message.kind !== 'plan' && message.kind !== 'change')) {
        continue;
      }
      const draft = await deps.drafts.find(caller(actor), message.draftId);
      if (draft?.status === 'pending') {
        pending.push({ kind: message.kind, draftId: message.draftId, name: sessionNameOf(draft.args) });
      }
    }
    const names = new Set(plans.map(plan => sessionNameOf({ ...plan.input })));
    const onlyOne = plans.length === 1 && pending.filter(draft => draft.kind === 'plan').length === 1;
    const superseded: string[] = [];
    for (const draft of pending) {
      if (draft.kind === 'plan' && !onlyOne && !names.has(draft.name)) {
        continue;
      }
      const service = draft.kind === 'plan' ? deps.plans : deps.changes;
      if (await service.supersede(actor, draft.draftId)) {
        superseded.push(draft.draftId);
      }
    }

    return superseded;
  }

  return {
    async send(actor, chatId, request, clockFormat, page) {
      const saved = chatId ? await deps.chats.messages(caller(actor), chatId, since()) : null;
      const { grants } = await deps.access(actor);
      // Anything saved under access the person no longer has is left out, before the last few are chosen.
      const history = await Promise.all(
        (saved ?? [])
          .filter(message => stillAllowed(message.access, grants))
          .slice(-ASSISTANT_HISTORY_LIMIT)
          .map(message => toHistory(actor, message)),
      );
      const outcome = await deps.ask(actor, request, { clockFormat, history, page });
      const replies = repliesOf(outcome);
      if (replies.length === 0) {
        return { chatId: saved ? chatId : null, outcome, superseded: [] };
      }
      const superseded = await replace(actor, saved ?? [], outcome);

      const id = saved && chatId ? chatId : deps.newId();
      const text = request.trim();
      if (!saved) {
        await deps.chats.create(caller(actor), {
          id,
          title: text.replace(/\s+/g, ' ').slice(0, TITLE_LENGTH),
          createdAt: deps.now(),
        });
      }
      await deps.chats.append(caller(actor), id, [
        { from: 'you', text, access: grants },
        ...replies.map(reply => ({ ...reply, access: grants })),
      ]);

      return { chatId: id, outcome, superseded };
    },

    list: actor => deps.chats.list(caller(actor), since()),

    async open(actor, chatId) {
      const saved = await deps.chats.messages(caller(actor), chatId, since());
      if (!saved) {
        return null;
      }

      const { enabled, grants } = await deps.access(actor);

      return Promise.all(
        saved.map(async (message): Promise<ChatEntry> => {
          const { access, ...shown } = message;
          if (shown.from === 'you') {
            // The person's own words stay theirs to read.
            return shown;
          }
          if (!enabled || !stillAllowed(access, grants)) {
            return { from: 'assistant', kind: 'hidden' };
          }

          if (shown.kind === 'plan') {
            return { ...shown, ...(await deps.plans.state(actor, shown.draftId)) };
          }

          return shown.kind === 'change' ? { ...shown, ...(await deps.changes.state(actor, shown.draftId)) } : shown;
        }),
      );
    },

    remove: (actor, chatId) => deps.chats.remove(caller(actor), chatId),

    async tidy(actor) {
      await deps.chats.removeExpired(caller(actor), since());
      await deps.drafts.forgetRequests(caller(actor), since());
    },
  };
}
