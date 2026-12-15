import { randomUUID } from 'node:crypto';
import {
  canProposeAsAgent,
  canReviewProposal,
  decideTransition,
  isPastExpiry,
  isProposalKind,
  isUuid,
  PROPOSAL_SCOPE_OF_KIND,
  proposalExpiresAt,
  proposalPayloadRefusal,
  type Actor,
  type ProposalKind,
  type ProposalStatus,
  type ReviewRefusal,
  type ProposeRefusal,
} from '@buxa/domain';
import { badRequest, conflict, forbidden, notFound } from '../shared/http/errors';
import type { AuditData } from '../shared/audit/types';
import type { AgentCaller, ProposalAudit, ProposalRecord, ProposalRepository } from './ProposalRepository';

/** Refusals shown to the person or agent. They name the rule, never the stored data. */
const PROPOSE_MESSAGES: Record<ProposeRefusal, string> = {
  not_an_agent: 'Only an agent account can propose.',
  agents_off: 'Agents are turned off for this camp.',
};

const REVIEW_MESSAGES: Record<ReviewRefusal, string> = {
  unknown_kind: 'This kind of proposal is not known.',
  decider_is_agent: 'An agent account cannot decide a proposal.',
  self_decision: 'You cannot decide a proposal you proposed.',
  not_permitted: 'Your role cannot decide this kind of proposal.',
};

export const PROPOSAL_EXPIRED_MESSAGE = 'This proposal has expired. It can no longer be approved, rejected or applied.';
export const PROPOSAL_NOT_APPROVED_MESSAGE = 'Only an approved proposal can be applied.';

const AGENT_KEY = /^[a-z][a-z_]{1,39}$/;
const NOTE_MAX = 500;

export interface ProposeInput {
  /** The agent that makes the proposal, for example `triage`. Stored on the proposal and in the audit trail. */
  agentKey: string;
  kind: ProposalKind;
  /** The project (task triage) or the session (session draft) the proposal concerns. */
  scopeId: string;
  payload: Record<string, unknown>;
}

export interface ProposalListFilter {
  kind?: ProposalKind;
  status?: ProposalStatus;
}

/**
 * What a kind's handler does when its proposal is applied. It calls the normal services (so the same rules and audit apply) and
 * receives the approving person and the proposal. The triage and session workstreams provide the real handlers.
 */
export type ProposalApplyHandler = (ctx: { actor: Actor; proposal: ProposalRecord }) => Promise<void>;

export interface ProposalServiceDeps {
  repo: ProposalRepository;
  handlers?: Partial<Record<ProposalKind, ProposalApplyHandler>>;
  now?: () => Date;
  newId?: () => string;
}

export interface ProposalService {
  propose(caller: AgentCaller, input: ProposeInput): Promise<ProposalRecord>;
  get(actor: Actor, id: string): Promise<ProposalRecord>;
  list(actor: Actor, filter?: ProposalListFilter): Promise<ProposalRecord[]>;
  approve(actor: Actor, id: string, note?: string | null): Promise<ProposalRecord>;
  reject(actor: Actor, id: string, note?: string | null): Promise<ProposalRecord>;
  apply(actor: Actor, id: string): Promise<ProposalRecord>;
}

/** The fields every proposal audit row carries: the kind, the agent that proposed it, and the scope. Never the payload. */
function baseData(p: ProposalRecord): AuditData {
  return {
    kind: p.kind,
    agent_key: p.agentKey,
    agent_user_id: p.proposerUserId,
    scope_type: p.scopeType,
    scope_id: p.scopeId,
  };
}

function cleanNote(note: string | null | undefined): string | null {
  const trimmed = (note ?? '').trim();
  if (trimmed.length > NOTE_MAX) {
    throw badRequest(`The note can be at most ${NOTE_MAX} characters.`);
  }

  return trimmed.length === 0 ? null : trimmed;
}

/**
 * The proposal lifecycle (ADR 0003, decision 4; docs/agents/AI-AGENTS.md). Agents propose; people approve, reject and apply.
 *
 * Expiry is lazy: a proposal past expires_at is moved to expired by a transition when it is next read, listed or decided, and that
 * transition is audited. A proposal is never expired by a timer, and nothing else computes its status.
 */
export function createProposalService({
  repo,
  handlers = {},
  now = () => new Date(),
  newId = randomUUID,
}: ProposalServiceDeps): ProposalService {
  /** The proposal, or not found. Row-level security hides proposals a person may not see, so they read as not found. */
  async function visible(actor: Actor, id: string): Promise<ProposalRecord> {
    if (!isUuid(id)) {
      throw notFound('Proposal not found.');
    }
    const found = await repo.findById(actor, id);
    if (!found) {
      throw notFound('Proposal not found.');
    }

    return found;
  }

  /** Moves a proposal past its expiry to expired, and audits it. The reader is recorded as the actor. */
  async function expireIfDue(actor: Actor, proposal: ProposalRecord, at: Date): Promise<boolean> {
    if (proposal.status !== 'proposed' || !isPastExpiry(proposal.expiresAt, at)) {
      return false;
    }
    const audit: ProposalAudit = {
      action: 'proposal.expired',
      actorUserId: actor.userId,
      data: { ...baseData(proposal), expires_at: proposal.expiresAt.toISOString() },
    };

    return repo.expire(actor, proposal.id, at, audit);
  }

  /** Who may decide: the rule in libs/domain, checked against the person's own agent flag. */
  async function requireReviewer(actor: Actor, proposal: ProposalRecord): Promise<void> {
    const decision = canReviewProposal(actor, proposal, { isAgent: await repo.signedInIsAgent(actor) });
    if (!decision.allow) {
      throw forbidden(REVIEW_MESSAGES[decision.reason]);
    }
  }

  async function decide(actor: Actor, id: string, to: 'approved' | 'rejected', note: string | null | undefined) {
    const proposal = await visible(actor, id);
    await requireReviewer(actor, proposal);
    const at = now();
    if (await expireIfDue(actor, proposal, at)) {
      throw conflict(PROPOSAL_EXPIRED_MESSAGE);
    }
    const transition = decideTransition(proposal.status, to);
    if (!transition.allow) {
      throw conflict(`This proposal is already ${proposal.status}.`);
    }
    const decisionNote = cleanNote(note);
    const name = await repo.nameOf(actor);
    const updated = await repo.decide(actor, id, to, {
      note: decisionNote,
      at,
      audit: {
        action: to === 'approved' ? 'proposal.approved' : 'proposal.rejected',
        actorUserId: actor.userId,
        data: { ...baseData(proposal), decided_by_name: name, note: decisionNote },
      },
    });
    if (!updated) {
      throw conflict('This proposal was decided a moment ago. Reload to see its status.');
    }

    return updated;
  }

  return {
    async propose(caller, input) {
      const context = await repo.agentContext(caller);
      const permitted = canProposeAsAgent(context);
      if (!permitted.allow) {
        throw forbidden(PROPOSE_MESSAGES[permitted.reason]);
      }
      if (!isProposalKind(input.kind)) {
        throw badRequest('This kind of proposal is not known.');
      }
      if (!AGENT_KEY.test(input.agentKey)) {
        throw badRequest('The agent key must be lower case letters and underscores.');
      }
      if (!isUuid(input.scopeId)) {
        throw badRequest('Choose the project or session the proposal concerns.');
      }
      const payloadProblem = proposalPayloadRefusal(input.payload);
      if (payloadProblem === 'not_an_object') {
        throw badRequest('The proposal payload must be an object.');
      }
      if (payloadProblem === 'too_large') {
        throw badRequest('The proposal payload is too large.');
      }

      const createdAt = now();
      const scopeType = PROPOSAL_SCOPE_OF_KIND[input.kind];
      const record = await repo.insert(
        caller,
        {
          id: newId(),
          orgId: caller.orgId,
          agentKey: input.agentKey,
          proposerUserId: caller.userId,
          kind: input.kind,
          scopeType,
          scopeId: input.scopeId,
          status: 'proposed',
          payload: input.payload,
          createdAt,
          expiresAt: proposalExpiresAt(createdAt),
        },
        {
          action: 'proposal.created',
          actorUserId: caller.userId,
          data: {
            kind: input.kind,
            agent_key: input.agentKey,
            agent_user_id: caller.userId,
            scope_type: scopeType,
            scope_id: input.scopeId,
            expires_at: proposalExpiresAt(createdAt).toISOString(),
          },
        },
      );

      return record;
    },

    async get(actor, id) {
      const proposal = await visible(actor, id);
      if (await expireIfDue(actor, proposal, now())) {
        return visible(actor, id);
      }

      return proposal;
    },

    async list(actor, filter = {}) {
      const at = now();
      const rows = await repo.list(actor, filter);
      let expiredAny = false;
      for (const row of rows) {
        if (await expireIfDue(actor, row, at)) {
          expiredAny = true;
        }
      }

      return expiredAny ? repo.list(actor, filter) : rows;
    },

    approve(actor, id, note) {
      return decide(actor, id, 'approved', note);
    },

    reject(actor, id, note) {
      return decide(actor, id, 'rejected', note);
    },

    async apply(actor, id) {
      const proposal = await visible(actor, id);
      await requireReviewer(actor, proposal);
      if (!decideTransition(proposal.status, 'applied').allow) {
        throw conflict(PROPOSAL_NOT_APPROVED_MESSAGE);
      }
      const handler = handlers[proposal.kind];
      if (!handler) {
        throw conflict('No handler is set up for this kind of proposal yet.');
      }
      const at = now();
      const outcome = await repo.applyLocked(
        actor,
        id,
        at,
        async current => handler({ actor, proposal: current }),
        current => ({ action: 'proposal.applied', actorUserId: actor.userId, data: baseData(current) }),
      );
      if (outcome === 'not_found') {
        throw notFound('Proposal not found.');
      }
      if (outcome === 'not_approved') {
        throw conflict(PROPOSAL_NOT_APPROVED_MESSAGE);
      }

      return visible(actor, id);
    },
  };
}
