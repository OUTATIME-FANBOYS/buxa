import { ACTIVITY_ACTIONS, proposalResult } from './activity';
import type { Switches } from './switches';
import type {
  AssistantAudit,
  AssistantAuditEntry,
  AssistantCaller,
  DraftPatch,
  DraftRecord,
  DraftStatus,
  DraftStore,
  KillSwitchStore,
  AssistantActivity,
  RoleSwitches,
  ChatStore,
  ChatSummary,
  StoredMessage,
} from './types';
import { REQUEST_REMOVED } from './types';

const ACTIVITY = new Set(ACTIVITY_ACTIONS);

/** Drafts, the kill switch and the audit rows in memory, for the unit tests. Scoped by camp and person, as the database is. */
export class InMemoryAssistantStore implements DraftStore, KillSwitchStore, AssistantAudit {
  readonly drafts: DraftRecord[] = [];
  readonly auditRows: AssistantAuditEntry[] = [];
  private readonly enabledByOrg = new Map<string, boolean>();
  private readonly rolesByOrg = new Map<string, RoleSwitches>();

  insert(draft: DraftRecord): Promise<void> {
    this.drafts.push({ ...draft });

    return Promise.resolve();
  }

  saveRun(caller: AssistantCaller, draftId: string, run: Record<string, unknown>): Promise<void> {
    const draft = this.mine(caller, draftId);
    if (draft) {
      draft.run = structuredClone(run);
    }

    return Promise.resolve();
  }

  requestStop(caller: AssistantCaller, draftId: string): Promise<void> {
    const draft = this.mine(caller, draftId);
    if (draft) {
      draft.stopRequested = true;
    }

    return Promise.resolve();
  }

  private mine(caller: AssistantCaller, draftId: string): DraftRecord | undefined {
    return this.drafts.find(row => row.id === draftId && row.orgId === caller.orgId && row.userId === caller.userId);
  }

  forgetRequests(caller: AssistantCaller, before: Date): Promise<void> {
    for (const draft of this.drafts) {
      const mine = draft.orgId === caller.orgId && draft.userId === caller.userId;
      if (mine && draft.createdAt < before && !['confirmed', 'changed', 'undone'].includes(draft.status)) {
        draft.requestText = REQUEST_REMOVED;
      }
    }

    return Promise.resolve();
  }

  find(caller: AssistantCaller, draftId: string): Promise<DraftRecord | null> {
    const draft = this.drafts.find(
      row => row.id === draftId && row.orgId === caller.orgId && row.userId === caller.userId,
    );

    return Promise.resolve(draft ? { ...draft } : null);
  }

  transition(caller: AssistantCaller, draftId: string, from: DraftStatus, patch: DraftPatch): Promise<boolean> {
    const draft = this.drafts.find(
      row => row.id === draftId && row.orgId === caller.orgId && row.userId === caller.userId,
    );
    if (!draft || draft.status !== from) {
      return Promise.resolve(false);
    }
    draft.status = patch.status;
    draft.decidedAt = patch.at;
    if (patch.decisionArgs !== undefined) {
      draft.decisionArgs = patch.decisionArgs;
    }
    if (patch.resultId !== undefined) {
      draft.resultId = patch.resultId;
    }

    return Promise.resolve(true);
  }

  isEnabled(caller: AssistantCaller): Promise<boolean> {
    return Promise.resolve(this.enabledByOrg.get(caller.orgId) ?? false);
  }

  setEnabled(caller: AssistantCaller, enabled: boolean): Promise<void> {
    this.enabledByOrg.set(caller.orgId, enabled);

    return Promise.resolve();
  }

  private readonly switchesByOrg = new Map<string, Switches>();

  switches(caller: AssistantCaller): Promise<Switches> {
    return Promise.resolve(this.switchesByOrg.get(caller.orgId) ?? {});
  }

  setSwitches(caller: AssistantCaller, switches: Switches): Promise<void> {
    this.switchesByOrg.set(caller.orgId, switches);

    return Promise.resolve();
  }

  roles(caller: AssistantCaller): Promise<RoleSwitches> {
    return Promise.resolve(this.rolesByOrg.get(caller.orgId) ?? { admins: true, teachers: true });
  }

  setRoles(caller: AssistantCaller, roles: RoleSwitches): Promise<void> {
    this.rolesByOrg.set(caller.orgId, roles);

    return Promise.resolve();
  }

  activity(caller: AssistantCaller): Promise<AssistantActivity[]> {
    return Promise.resolve(
      this.auditRows
        .filter(row => row.actor.orgId === caller.orgId && ACTIVITY.has(row.action))
        .reverse()
        .map(row => ({
          at: new Date().toISOString(),
          person: row.actor.userId,
          action: row.action,
          tool: 'tool' in row.data ? row.data.tool : null,
          result: proposalResult({
            action: row.action,
            result: 'result' in row.data ? (row.data.result ?? '') : '',
            at: new Date(),
            followedUp: this.auditRows.some(other => other.entityId === row.entityId && other.action !== row.action),
          }),
          subject: null,
        })),
    );
  }

  record(entry: AssistantAuditEntry): Promise<void> {
    this.auditRows.push(entry);

    return Promise.resolve();
  }
}

export class InMemoryChatStore implements ChatStore {
  readonly chats: Array<AssistantCaller & { id: string; title: string; createdAt: Date; messages: StoredMessage[] }> =
    [];

  private mine(caller: AssistantCaller, since: Date) {
    return this.chats.filter(c => c.userId === caller.userId && c.orgId === caller.orgId && c.createdAt >= since);
  }

  list(caller: AssistantCaller, since: Date): Promise<ChatSummary[]> {
    const newest = [...this.mine(caller, since)].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return Promise.resolve(newest.map(c => ({ id: c.id, title: c.title, createdAt: c.createdAt.toISOString() })));
  }

  messages(caller: AssistantCaller, chatId: string, since: Date): Promise<StoredMessage[] | null> {
    const chat = this.mine(caller, since).find(c => c.id === chatId);

    return Promise.resolve(chat ? structuredClone(chat.messages) : null);
  }

  create(caller: AssistantCaller, chat: { id: string; title: string; createdAt: Date }): Promise<void> {
    this.chats.push({ userId: caller.userId, orgId: caller.orgId, ...chat, messages: [] });

    return Promise.resolve();
  }

  append(caller: AssistantCaller, chatId: string, messages: StoredMessage[]): Promise<void> {
    this.mine(caller, new Date(0))
      .find(c => c.id === chatId)
      ?.messages.push(...structuredClone(messages));

    return Promise.resolve();
  }

  remove(caller: AssistantCaller, chatId: string): Promise<boolean> {
    const index = this.chats.findIndex(c => c.id === chatId && c.userId === caller.userId && c.orgId === caller.orgId);
    if (index >= 0) {
      this.chats.splice(index, 1);
    }

    return Promise.resolve(index >= 0);
  }

  removeExpired(caller: AssistantCaller, before: Date): Promise<number> {
    const old = this.chats.filter(c => c.orgId === caller.orgId && c.userId === caller.userId && c.createdAt < before);
    for (const chat of old) {
      this.chats.splice(this.chats.indexOf(chat), 1);
    }

    return Promise.resolve(old.length);
  }
}
