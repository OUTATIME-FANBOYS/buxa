import type { Actor, ProposalKind, ProposalStatus } from '@buxa/domain';
import type { AuditAction } from '@buxa/domain';
import type { AuditData } from '../shared/audit/types';

/** The caller of an agent action: the agent account's user id and the camp it proposes into. */
export interface AgentCaller {
  userId: string;
  orgId: string;
}

/** One proposal as the service sees it. The payload is the kind's own data, validated on write. */
export interface ProposalRecord {
  id: string;
  orgId: string;
  agentKey: string;
  proposerUserId: string;
  kind: ProposalKind;
  scopeType: 'project' | 'session';
  scopeId: string;
  status: ProposalStatus;
  payload: Record<string, unknown>;
  createdAt: Date;
  expiresAt: Date;
  decidedBy: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  appliedAt: Date | null;
}

/** The audit row a transition writes. The repository writes it in the same transaction as the change. */
export interface ProposalAudit {
  action: Extract<AuditAction, `proposal.${string}`>;
  /** Who did it: the agent for a proposal, the person for a decision, the reader for an expiry. */
  actorUserId: string;
  data: AuditData;
}

export type NewProposal = Omit<ProposalRecord, 'decidedBy' | 'decidedAt' | 'decisionNote' | 'appliedAt'>;

export interface AgentContext {
  /** True when the signed-in user is an agent account. */
  isAgent: boolean;
  /** True when the camp the request is set to has agents switched on. */
  agentsEnabled: boolean;
}

/**
 * Stores proposals. Every method runs as the signed-in user in the camp (withOrg), so row-level security decides what may be read or
 * changed. A method that changes a proposal writes its audit row in the same transaction.
 */
export interface ProposalRepository {
  /** Whether the signed-in user is an agent account and whether the camp has agents on. */
  agentContext(caller: AgentCaller): Promise<AgentContext>;
  /** Whether the signed-in person is an agent account (an agent never decides). */
  signedInIsAgent(actor: Actor): Promise<boolean>;
  /** The display name of the signed-in person, for the audit trail. */
  nameOf(actor: Actor): Promise<string>;
  insert(caller: AgentCaller, proposal: NewProposal, audit: ProposalAudit): Promise<ProposalRecord>;
  findById(actor: Pick<Actor, 'userId' | 'orgId'>, id: string): Promise<ProposalRecord | null>;
  list(
    actor: Pick<Actor, 'userId' | 'orgId'>,
    filter: { kind?: ProposalKind; status?: ProposalStatus },
  ): Promise<ProposalRecord[]>;
  /** proposed to expired, only while the row is still proposed and past its expiry. Returns false when nothing changed. */
  expire(actor: Pick<Actor, 'userId' | 'orgId'>, id: string, now: Date, audit: ProposalAudit): Promise<boolean>;
  /** proposed to approved or rejected, only while the row is still proposed. Returns null when nothing changed. */
  decide(
    actor: Actor,
    id: string,
    to: 'approved' | 'rejected',
    decision: { note: string | null; at: Date; audit: ProposalAudit },
  ): Promise<ProposalRecord | null>;
  /**
   * approved to applied. The row is locked, the perform step runs (the kind's handler), and then the row is marked applied and audited,
   * all in one transaction. Returns 'not_approved' when the row is no longer approved (a concurrent apply won).
   */
  applyLocked(
    actor: Actor,
    id: string,
    at: Date,
    perform: (proposal: ProposalRecord) => Promise<void>,
    audit: (proposal: ProposalRecord) => ProposalAudit,
  ): Promise<'applied' | 'not_approved' | 'not_found'>;
}
