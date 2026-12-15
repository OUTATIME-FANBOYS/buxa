/**
 * Who may propose, review and apply a proposal (docs/agents/AI-AGENTS.md, "Approval"; principle 5). Pure. The database repeats the
 * role rule (migration 0025), so a rule cannot be bypassed by calling the database directly.
 *
 * - Only an agent account may propose, and only while the camp's agents switch is on.
 * - A task proposal is decided by a board manager (tasks:manage_board: admins and owners).
 * - A session proposal is decided by an admin or an owner.
 * - An agent account never decides, and nobody decides a proposal they proposed.
 */

import { can, type Actor } from '../permissions';
import type { ProposalKind } from './lifecycle';

export type ProposeRefusal = 'not_an_agent' | 'agents_off';

export type ReviewRefusal = 'unknown_kind' | 'decider_is_agent' | 'self_decision' | 'not_permitted';

export type ProposalDecision<R extends string> = { allow: true } | { allow: false; reason: R };

/** An agent may propose only when it is an agent account and its camp has agents switched on. */
export function canProposeAsAgent(input: {
  isAgent: boolean;
  agentsEnabled: boolean;
}): ProposalDecision<ProposeRefusal> {
  if (!input.isAgent) {
    return { allow: false, reason: 'not_an_agent' };
  }
  if (!input.agentsEnabled) {
    return { allow: false, reason: 'agents_off' };
  }

  return { allow: true };
}

/** The permission to review (approve, reject, apply) a kind of proposal, for a person with this actor. Ignores who proposed it. */
export function canReviewKind(actor: Actor, kind: ProposalKind): ProposalDecision<ReviewRefusal> {
  if (kind === 'task_triage') {
    return can(actor, 'tasks:manage_board') ? { allow: true } : { allow: false, reason: 'not_permitted' };
  }
  if (kind === 'session_draft') {
    const adminOrOwner = actor.role === 'admin' || actor.role === 'owner';

    return adminOrOwner && !actor.archived ? { allow: true } : { allow: false, reason: 'not_permitted' };
  }

  return { allow: false, reason: 'unknown_kind' };
}

/** The full rule for approving, rejecting or applying one proposal. */
export function canReviewProposal(
  actor: Actor,
  proposal: { kind: string; proposerUserId: string },
  decider: { isAgent: boolean },
): ProposalDecision<ReviewRefusal> {
  if (decider.isAgent) {
    return { allow: false, reason: 'decider_is_agent' };
  }
  if (actor.userId === proposal.proposerUserId) {
    return { allow: false, reason: 'self_decision' };
  }
  if (proposal.kind !== 'task_triage' && proposal.kind !== 'session_draft') {
    return { allow: false, reason: 'unknown_kind' };
  }

  return canReviewKind(actor, proposal.kind);
}
