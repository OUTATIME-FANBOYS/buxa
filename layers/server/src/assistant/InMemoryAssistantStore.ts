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
} from './types';

const ACTIVITY = new Set(['assistant.create_session', 'assistant.discard', 'assistant.undo']);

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
          result: 'result' in row.data ? (row.data.result ?? '') : '',
        })),
    );
  }

  record(entry: AssistantAuditEntry): Promise<void> {
    this.auditRows.push(entry);

    return Promise.resolve();
  }
}
