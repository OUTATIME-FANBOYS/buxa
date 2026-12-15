import { describe, expect, it } from 'vitest';
import { canProposeAsAgent, canReviewKind, canReviewProposal, type Actor, type Role } from '../src';

const person = (role: Role, userId = 'person-1', extra: Partial<Actor> = {}): Actor => ({
  userId,
  orgId: 'camp-1',
  role,
  ...extra,
});

const PROPOSAL = { kind: 'task_triage', proposerUserId: 'agent-1' };

describe('proposing', () => {
  it('lets an agent account propose when the camp has agents on', () => {
    expect(canProposeAsAgent({ isAgent: true, agentsEnabled: true })).toEqual({ allow: true });
  });

  it('refuses a person, even on a camp with agents on', () => {
    expect(canProposeAsAgent({ isAgent: false, agentsEnabled: true })).toEqual({
      allow: false,
      reason: 'not_an_agent',
    });
  });

  it('refuses an agent when the camp has agents off (the default)', () => {
    expect(canProposeAsAgent({ isAgent: true, agentsEnabled: false })).toEqual({ allow: false, reason: 'agents_off' });
  });
});

describe('reviewing task proposals (board managers: tasks:manage_board)', () => {
  it.each<Role>(['owner', 'admin'])('lets %s review a task proposal', role => {
    expect(canReviewKind(person(role), 'task_triage')).toEqual({ allow: true });
  });

  it.each<Role>(['staff', 'viewer'])('refuses %s, who is not a board manager', role => {
    expect(canReviewKind(person(role), 'task_triage')).toEqual({ allow: false, reason: 'not_permitted' });
  });

  it('refuses an admin on an archived camp', () => {
    expect(canReviewKind(person('admin', 'p', { archived: true }), 'task_triage')).toEqual({
      allow: false,
      reason: 'not_permitted',
    });
  });
});

describe('reviewing session proposals (admin or owner)', () => {
  it.each<Role>(['owner', 'admin'])('lets %s review a session proposal', role => {
    expect(canReviewKind(person(role), 'session_draft')).toEqual({ allow: true });
  });

  it.each<Role>(['staff', 'viewer'])('refuses %s', role => {
    expect(canReviewKind(person(role), 'session_draft')).toEqual({ allow: false, reason: 'not_permitted' });
  });

  it('refuses an owner on an archived camp', () => {
    expect(canReviewKind(person('owner', 'p', { archived: true }), 'session_draft')).toEqual({
      allow: false,
      reason: 'not_permitted',
    });
  });

  it('refuses an unknown kind', () => {
    expect(canReviewKind(person('owner'), 'invoice' as never)).toEqual({ allow: false, reason: 'unknown_kind' });
  });
});

describe('the full rule for one proposal', () => {
  it("lets an admin approve someone else's proposal", () => {
    expect(canReviewProposal(person('admin'), PROPOSAL, { isAgent: false })).toEqual({ allow: true });
  });

  it('refuses an agent account as the decider, even with the owner role', () => {
    expect(canReviewProposal(person('owner', 'agent-2'), PROPOSAL, { isAgent: true })).toEqual({
      allow: false,
      reason: 'decider_is_agent',
    });
  });

  it('refuses a person deciding their own proposal', () => {
    expect(canReviewProposal(person('owner', 'agent-1'), PROPOSAL, { isAgent: false })).toEqual({
      allow: false,
      reason: 'self_decision',
    });
  });

  it('refuses a viewer, who has no board permission', () => {
    expect(canReviewProposal(person('viewer'), PROPOSAL, { isAgent: false })).toEqual({
      allow: false,
      reason: 'not_permitted',
    });
  });

  it('checks the agent flag before the self rule, so an agent is always refused as the decider', () => {
    expect(canReviewProposal(person('owner', 'agent-1'), PROPOSAL, { isAgent: true })).toEqual({
      allow: false,
      reason: 'decider_is_agent',
    });
  });
});
