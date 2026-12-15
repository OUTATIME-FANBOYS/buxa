/* eslint-disable @typescript-eslint/require-await -- the in-memory adapter keeps the async interface without awaiting I/O */
import type { Actor, ProposalKind, ProposalStatus } from '@buxa/domain';
import type {
  AgentCaller,
  AgentContext,
  NewProposal,
  ProposalAudit,
  ProposalRecord,
  ProposalRepository,
} from './ProposalRepository';

/** A stored audit row, as the in-memory adapter keeps it for tests. */
export interface MemoryAuditRow extends ProposalAudit {
  entityId: string;
  orgId: string;
}

/**
 * In-memory adapter for unit tests. It keeps the same rules the database does for the transitions the service asks for (a row moves
 * only from proposed, or from approved to applied), so a test sees the same refusals. It does not model row-level security: the
 * Postgres tests cover that.
 */
export class InMemoryProposalRepository implements ProposalRepository {
  readonly rows = new Map<string, ProposalRecord>();
  readonly audit: MemoryAuditRow[] = [];
  private readonly agents = new Set<string>();
  private readonly agentsOn = new Set<string>();
  private readonly names = new Map<string, string>();

  /** Marks a user as an agent account. */
  addAgent(userId: string): void {
    this.agents.add(userId);
  }

  /** Turns agents on or off for a camp. */
  setAgentsEnabled(orgId: string, enabled: boolean): void {
    if (enabled) {
      this.agentsOn.add(orgId);
    } else {
      this.agentsOn.delete(orgId);
    }
  }

  setName(userId: string, name: string): void {
    this.names.set(userId, name);
  }

  async agentContext(caller: AgentCaller): Promise<AgentContext> {
    return { isAgent: this.agents.has(caller.userId), agentsEnabled: this.agentsOn.has(caller.orgId) };
  }

  async signedInIsAgent(actor: Actor): Promise<boolean> {
    return this.agents.has(actor.userId);
  }

  async nameOf(actor: Actor): Promise<string> {
    return this.names.get(actor.userId) ?? 'Unknown person';
  }

  async insert(caller: AgentCaller, proposal: NewProposal, audit: ProposalAudit): Promise<ProposalRecord> {
    const record: ProposalRecord = {
      ...proposal,
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      appliedAt: null,
    };
    this.rows.set(record.id, record);
    this.audit.push({ ...audit, orgId: caller.orgId, entityId: record.id });

    return record;
  }

  async findById(actor: Pick<Actor, 'orgId'>, id: string): Promise<ProposalRecord | null> {
    const row = this.rows.get(id);

    return row && row.orgId === actor.orgId ? { ...row } : null;
  }

  async list(
    actor: Pick<Actor, 'orgId'>,
    filter: { kind?: ProposalKind; status?: ProposalStatus },
  ): Promise<ProposalRecord[]> {
    return [...this.rows.values()]
      .filter(row => row.orgId === actor.orgId)
      .filter(row => (filter.kind ? row.kind === filter.kind : true))
      .filter(row => (filter.status ? row.status === filter.status : true))
      .map(row => ({ ...row }));
  }

  async expire(actor: Pick<Actor, 'orgId'>, id: string, now: Date, audit: ProposalAudit): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || row.orgId !== actor.orgId || row.status !== 'proposed' || row.expiresAt.getTime() >= now.getTime()) {
      return false;
    }
    row.status = 'expired';
    this.audit.push({ ...audit, orgId: row.orgId, entityId: id });

    return true;
  }

  async decide(
    actor: Actor,
    id: string,
    to: 'approved' | 'rejected',
    decision: { note: string | null; at: Date; audit: ProposalAudit },
  ): Promise<ProposalRecord | null> {
    const row = this.rows.get(id);
    if (!row || row.orgId !== actor.orgId || row.status !== 'proposed') {
      return null;
    }
    Object.assign(row, { status: to, decidedBy: actor.userId, decidedAt: decision.at, decisionNote: decision.note });
    this.audit.push({ ...decision.audit, orgId: row.orgId, entityId: id });

    return { ...row };
  }

  async applyLocked(
    actor: Actor,
    id: string,
    at: Date,
    perform: (proposal: ProposalRecord) => Promise<void>,
    audit: (proposal: ProposalRecord) => ProposalAudit,
  ): Promise<'applied' | 'not_approved' | 'not_found'> {
    const row = this.rows.get(id);
    if (!row || row.orgId !== actor.orgId) {
      return 'not_found';
    }
    if (row.status !== 'approved') {
      return 'not_approved';
    }
    await perform({ ...row });
    row.status = 'applied';
    row.appliedAt = at;
    const entry = audit({ ...row });
    this.audit.push({ ...entry, orgId: row.orgId, entityId: id });

    return 'applied';
  }
}
