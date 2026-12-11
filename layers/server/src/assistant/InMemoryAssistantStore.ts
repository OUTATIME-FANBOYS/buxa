import type {
  AssistantAudit,
  AssistantAuditEntry,
  AssistantCaller,
  DraftPatch,
  DraftRecord,
  DraftStatus,
  DraftStore,
  KillSwitchStore,
} from './types';

/** Drafts, the kill switch and the audit rows in memory, for the unit tests. Scoped by camp and person, as the database is. */
export class InMemoryAssistantStore implements DraftStore, KillSwitchStore, AssistantAudit {
  readonly drafts: DraftRecord[] = [];
  readonly auditRows: AssistantAuditEntry[] = [];
  private readonly enabledByOrg = new Map<string, boolean>();

  insert(draft: DraftRecord): Promise<void> {
    this.drafts.push({ ...draft });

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

  record(entry: AssistantAuditEntry): Promise<void> {
    this.auditRows.push(entry);

    return Promise.resolve();
  }
}
