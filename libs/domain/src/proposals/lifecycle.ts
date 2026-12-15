/**
 * The proposal lifecycle (docs/adr/0003, decision 4; docs/agents/AI-AGENTS.md, principle 2). Pure: no database, no framework.
 * A proposal's status is stored and moves only along the transitions listed here. Any other move is refused, and so is a move from
 * a status that is not in the list. Nothing else decides a status: expiry is a transition too (proposed to expired), made when the
 * proposal is read after its expires_at has passed.
 */

export const PROPOSAL_STATUSES = ['proposed', 'approved', 'rejected', 'expired', 'applied'] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/** A proposal's kind names the change it asks for. Each kind has one handler that applies it through the normal services. */
export const PROPOSAL_KINDS = ['task_triage', 'session_draft'] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];

/** The scope a kind concerns: a task triage concerns a project, a session draft concerns a session. */
export const PROPOSAL_SCOPE_TYPES = ['project', 'session'] as const;
export type ProposalScopeType = (typeof PROPOSAL_SCOPE_TYPES)[number];

export const PROPOSAL_SCOPE_OF_KIND: Record<ProposalKind, ProposalScopeType> = {
  task_triage: 'project',
  session_draft: 'session',
};

/** Owner decision: a proposal stays open for 14 days from creation, then expires. */
export const PROPOSAL_TTL_DAYS = 14;
export const PROPOSAL_TTL_MS = PROPOSAL_TTL_DAYS * 24 * 60 * 60 * 1000;

/** The most a payload may weigh once stored as JSON. Larger payloads are refused on write. */
export const PROPOSAL_PAYLOAD_MAX_BYTES = 8 * 1024;

const TRANSITIONS: Readonly<Record<ProposalStatus, readonly ProposalStatus[]>> = {
  proposed: ['approved', 'rejected', 'expired'],
  approved: ['applied'],
  rejected: [],
  expired: [],
  applied: [],
};

export const isProposalStatus = (value: unknown): value is ProposalStatus =>
  typeof value === 'string' && (PROPOSAL_STATUSES as readonly string[]).includes(value);

export const isProposalKind = (value: unknown): value is ProposalKind =>
  typeof value === 'string' && (PROPOSAL_KINDS as readonly string[]).includes(value);

export type TransitionDecision = { allow: true } | { allow: false; reason: 'unknown_status' | 'not_allowed' };

/** Whether a proposal may move from one status to another. Unknown statuses, and moves not in TRANSITIONS, are refused. */
export function decideTransition(from: unknown, to: unknown): TransitionDecision {
  if (!isProposalStatus(from) || !isProposalStatus(to)) {
    return { allow: false, reason: 'unknown_status' };
  }

  return TRANSITIONS[from].includes(to) ? { allow: true } : { allow: false, reason: 'not_allowed' };
}

/** The date a proposal created at `createdAt` expires: 14 days later. */
export const proposalExpiresAt = (createdAt: Date): Date => new Date(createdAt.getTime() + PROPOSAL_TTL_MS);

/** A proposal is past its expiry once the clock is strictly after expires_at. The status is then moved to expired by a transition. */
export const isPastExpiry = (expiresAt: Date, now: Date): boolean => now.getTime() > expiresAt.getTime();

/** The payload is a plain object no larger than the limit. Kind-specific shapes are checked by each kind's handler. */
export function proposalPayloadRefusal(payload: unknown): 'not_an_object' | 'too_large' | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return 'not_an_object';
  }
  const size = new TextEncoder().encode(JSON.stringify(payload)).length;

  return size > PROPOSAL_PAYLOAD_MAX_BYTES ? 'too_large' : null;
}
