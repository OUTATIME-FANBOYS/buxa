import { describe, expect, it, vi } from 'vitest';
import type { Actor, ProposalKind, Role } from '@buxa/domain';
import { createProposalService, PROPOSAL_EXPIRED_MESSAGE, type ProposalApplyHandler } from '../createProposalService';
import { InMemoryProposalRepository } from '../InMemoryProposalRepository';

const CAMP = '11111111-1111-4111-8111-111111111111';
const OTHER_CAMP = '22222222-2222-4222-8222-222222222222';
const AGENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PROJECT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SESSION = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const T0 = new Date('2026-12-01T09:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

const PEOPLE: Record<Role | 'other', string> = {
  owner: '10000000-0000-4000-8000-000000000001',
  admin: '10000000-0000-4000-8000-000000000002',
  staff: '10000000-0000-4000-8000-000000000003',
  viewer: '10000000-0000-4000-8000-000000000004',
  other: '10000000-0000-4000-8000-000000000005',
};

const actor = (role: Role, userId = PEOPLE[role], orgId = CAMP): Actor => ({ userId, orgId, role });

const triage = { agentKey: 'triage', kind: 'task_triage' as const, scopeId: PROJECT, payload: { columnId: 'todo' } };
const draft = {
  agentKey: 'session_drafter',
  kind: 'session_draft' as const,
  scopeId: SESSION,
  payload: { name: 'Winter' },
};

function setup(options: { agentsOn?: boolean; handlers?: Partial<Record<ProposalKind, ProposalApplyHandler>> } = {}) {
  let clock = T0;
  let n = 0;
  const repo = new InMemoryProposalRepository();
  repo.addAgent(AGENT);
  repo.setAgentsEnabled(CAMP, options.agentsOn ?? true);
  repo.setName(PEOPLE.owner, 'Olive Owner');
  repo.setName(PEOPLE.admin, 'Ada Admin');
  const service = createProposalService({
    repo,
    handlers: options.handlers,
    now: () => clock,
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  });

  return {
    repo,
    service,
    agent: { userId: AGENT, orgId: CAMP },
    advance: (ms: number) => {
      clock = new Date(clock.getTime() + ms);
    },
  };
}

/** Rejects with the thrown error's message, or resolves with the error's message as undefined. */
async function refusal(promise: Promise<unknown>): Promise<{ status: number; message: string }> {
  try {
    await promise;
  } catch (error) {
    const e = error as { statusCode?: number; message: string };

    return { status: e.statusCode ?? 0, message: e.message };
  }
  throw new Error('expected a refusal');
}

describe('propose', () => {
  it('creates a proposed row for an agent account, expiring 14 days later, with an audit row for the agent', async () => {
    const { service, repo, agent } = setup();
    const row = await service.propose(agent, triage);

    expect(row.status).toBe('proposed');
    expect(row.proposerUserId).toBe(AGENT);
    expect(row.scopeType).toBe('project');
    expect(row.createdAt).toEqual(T0);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(14 * DAY);
    expect(repo.audit).toHaveLength(1);
    const [created] = repo.audit;
    expect(created.action).toBe('proposal.created');
    expect(created.actorUserId).toBe(AGENT);
    expect(created.entityId).toBe(row.id);
    expect(created.data.kind).toBe('task_triage');
    expect(created.data.agent_key).toBe('triage');
    expect(created.data.agent_user_id).toBe(AGENT);
  });

  it('gives a session draft the session scope', async () => {
    const { service, agent } = setup();
    expect((await service.propose(agent, draft)).scopeType).toBe('session');
  });

  it('refuses everything while the camp has agents off (the default)', async () => {
    const { service, agent, repo } = setup({ agentsOn: false });
    expect(await refusal(service.propose(agent, triage))).toEqual({
      status: 403,
      message: 'Agents are turned off for this camp.',
    });
    expect(repo.rows.size).toBe(0);
  });

  it('refuses a person, even on a camp with agents on', async () => {
    const { service } = setup();
    const person = { userId: PEOPLE.owner, orgId: CAMP };
    expect(await refusal(service.propose(person, triage))).toEqual({
      status: 403,
      message: 'Only an agent account can propose.',
    });
  });

  it('refuses a payload that is not an object, or is too large', async () => {
    const { service, agent } = setup();
    expect((await refusal(service.propose(agent, { ...triage, payload: [1] as never }))).status).toBe(400);
    expect((await refusal(service.propose(agent, { ...triage, payload: { t: 'x'.repeat(9000) } }))).message).toBe(
      'The proposal payload is too large.',
    );
  });

  it('refuses a bad agent key, an unknown kind and a scope that is not an id', async () => {
    const { service, agent } = setup();
    expect((await refusal(service.propose(agent, { ...triage, agentKey: 'Triage Bot' }))).status).toBe(400);
    expect((await refusal(service.propose(agent, { ...triage, kind: 'invoice' as never }))).status).toBe(400);
    expect((await refusal(service.propose(agent, { ...triage, scopeId: 'not-an-id' }))).status).toBe(400);
  });
});

describe('approve and reject: who may decide', () => {
  it('lets an admin approve a task proposal and records the person and the agent in the audit row', async () => {
    const { service, agent, repo } = setup();
    const row = await service.propose(agent, triage);
    const approved = await service.approve(actor('admin'), row.id, '  looks right  ');

    expect(approved.status).toBe('approved');
    expect(approved.decidedBy).toBe(PEOPLE.admin);
    expect(approved.decisionNote).toBe('looks right');
    const audit = repo.audit.find(a => a.action === 'proposal.approved');
    expect(audit?.actorUserId).toBe(PEOPLE.admin);
    expect(audit?.data.decided_by_name).toBe('Ada Admin');
    expect(audit?.data.agent_user_id).toBe(AGENT);
    expect(audit?.data.agent_key).toBe('triage');
  });

  it('lets an owner approve a session proposal', async () => {
    const { service, agent } = setup();
    const row = await service.propose(agent, draft);
    expect((await service.approve(actor('owner'), row.id)).status).toBe('approved');
  });

  it.each<Role>(['staff', 'viewer'])('refuses %s to approve', async role => {
    const { service, agent } = setup();
    const row = await service.propose(agent, triage);
    expect((await refusal(service.approve(actor(role), row.id))).status).toBe(403);
    expect((await service.get(actor('owner'), row.id)).status).toBe('proposed');
  });

  it('refuses an agent account as the decider', async () => {
    const { service, agent } = setup();
    const row = await service.propose(agent, triage);
    const agentAsOwner = { userId: AGENT, orgId: CAMP, role: 'owner' as const };
    expect(await refusal(service.approve(agentAsOwner, row.id))).toEqual({
      status: 403,
      message: 'An agent account cannot decide a proposal.',
    });
  });

  it('refuses a person deciding a proposal they proposed', async () => {
    const { service, repo } = setup();
    // A person who is also the proposer (the rule is the same whoever the proposer is).
    const row = await repo.insert(
      { userId: PEOPLE.owner, orgId: CAMP },
      {
        id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        orgId: CAMP,
        agentKey: 'triage',
        proposerUserId: PEOPLE.owner,
        kind: 'task_triage',
        scopeType: 'project',
        scopeId: PROJECT,
        status: 'proposed',
        payload: {},
        createdAt: T0,
        expiresAt: new Date(T0.getTime() + 14 * DAY),
      },
      { action: 'proposal.created', actorUserId: PEOPLE.owner, data: {} },
    );
    expect(await refusal(service.approve(actor('owner'), row.id))).toEqual({
      status: 403,
      message: 'You cannot decide a proposal you proposed.',
    });
  });

  it('refuses a staff member approving a task proposal, even though staff may read the board', async () => {
    const { service, agent } = setup();
    const row = await service.propose(agent, triage);
    expect(await refusal(service.approve(actor('staff'), row.id))).toEqual({
      status: 403,
      message: 'Your role cannot decide this kind of proposal.',
    });
  });

  it('refuses a second decision on a decided proposal', async () => {
    const { service, agent } = setup();
    const row = await service.propose(agent, triage);
    await service.reject(actor('admin'), row.id);
    expect((await refusal(service.approve(actor('admin'), row.id))).message).toBe('This proposal is already rejected.');
  });

  it('records a rejection with the person and the agent, and it cannot then be approved', async () => {
    const { service, agent, repo } = setup();
    const row = await service.propose(agent, triage);
    const rejected = await service.reject(actor('admin'), row.id, 'Duplicate');
    expect(rejected.status).toBe('rejected');
    expect(repo.audit.at(-1)?.action).toBe('proposal.rejected');
    expect(repo.audit.at(-1)?.data.note).toBe('Duplicate');
    expect((await refusal(service.approve(actor('admin'), row.id))).status).toBe(409);
  });

  it('refuses a note over 500 characters', async () => {
    const { service, agent } = setup();
    const row = await service.propose(agent, triage);
    expect((await refusal(service.reject(actor('admin'), row.id, 'x'.repeat(501)))).status).toBe(400);
  });

  it("reads another camp's proposal as not found", async () => {
    const { service, agent } = setup();
    const row = await service.propose(agent, triage);
    expect((await refusal(service.approve(actor('admin', PEOPLE.admin, OTHER_CAMP), row.id))).status).toBe(404);
  });
});

describe('expiry: lazy, on read and on approve', () => {
  it('a proposal past expires_at reads as expired, and the expiry is recorded as a transition', async () => {
    const { service, agent, advance, repo } = setup();
    const row = await service.propose(agent, triage);
    advance(14 * DAY + 1);

    expect((await service.get(actor('admin'), row.id)).status).toBe('expired');
    expect(repo.rows.get(row.id)?.status).toBe('expired');
    expect(repo.audit.at(-1)).toEqual(
      expect.objectContaining({ action: 'proposal.expired', actorUserId: PEOPLE.admin }),
    );
  });

  it('a proposal exactly at expires_at is not yet expired', async () => {
    const { service, agent, advance } = setup();
    const row = await service.propose(agent, triage);
    advance(14 * DAY);
    expect((await service.get(actor('admin'), row.id)).status).toBe('proposed');
  });

  it('list also expires what is past its expiry', async () => {
    const { service, agent, advance } = setup();
    await service.propose(agent, triage);
    advance(15 * DAY);
    const rows = await service.list(actor('admin'));
    expect(rows.map(r => r.status)).toEqual(['expired']);
  });

  it('refuses to approve an expired proposal, and marks it expired', async () => {
    const { service, agent, advance, repo } = setup();
    const row = await service.propose(agent, triage);
    advance(14 * DAY + 1);

    expect(await refusal(service.approve(actor('admin'), row.id))).toEqual({
      status: 409,
      message: PROPOSAL_EXPIRED_MESSAGE,
    });
    expect(repo.rows.get(row.id)?.status).toBe('expired');
    expect(repo.rows.get(row.id)?.decidedBy).toBeNull();
  });

  it('an expired proposal cannot be rejected either, and cannot be applied', async () => {
    const { service, agent, advance } = setup({ handlers: { task_triage: vi.fn() } });
    const row = await service.propose(agent, triage);
    advance(14 * DAY + 1);
    expect((await refusal(service.reject(actor('admin'), row.id))).status).toBe(409);
    expect((await refusal(service.apply(actor('admin'), row.id))).status).toBe(409);
  });

  it('an approved proposal is not expired by time', async () => {
    const { service, agent, advance } = setup({ handlers: { task_triage: vi.fn() } });
    const row = await service.propose(agent, triage);
    await service.approve(actor('admin'), row.id);
    advance(30 * DAY);
    expect((await service.get(actor('admin'), row.id)).status).toBe('approved');
  });
});

describe('apply: approved to applied, through the kind handler', () => {
  it('calls the handler for the kind with the approving person, then marks the proposal applied and audits it', async () => {
    const handler = vi.fn<ProposalApplyHandler>(async () => {});
    const { service, agent, repo } = setup({ handlers: { task_triage: handler } });
    const row = await service.propose(agent, triage);
    await service.approve(actor('admin'), row.id);

    const applied = await service.apply(actor('admin'), row.id);

    expect(applied.status).toBe('applied');
    expect(applied.appliedAt).toEqual(T0);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0].actor).toEqual(actor('admin'));
    expect(handler.mock.calls[0][0].proposal.id).toBe(row.id);
    expect(repo.audit.at(-1)).toEqual(
      expect.objectContaining({ action: 'proposal.applied', actorUserId: PEOPLE.admin }),
    );
  });

  it('dispatches by kind: a session draft uses the session handler, not the task one', async () => {
    const taskHandler = vi.fn<ProposalApplyHandler>(async () => {});
    const sessionHandler = vi.fn<ProposalApplyHandler>(async () => {});
    const { service, agent } = setup({ handlers: { task_triage: taskHandler, session_draft: sessionHandler } });
    const row = await service.propose(agent, draft);
    await service.approve(actor('owner'), row.id);
    await service.apply(actor('owner'), row.id);
    expect(sessionHandler).toHaveBeenCalledTimes(1);
    expect(taskHandler).not.toHaveBeenCalled();
  });

  it('refuses to apply a proposal that is not approved', async () => {
    const handler = vi.fn<ProposalApplyHandler>(async () => {});
    const { service, agent } = setup({ handlers: { task_triage: handler } });
    const row = await service.propose(agent, triage);
    expect(await refusal(service.apply(actor('admin'), row.id))).toEqual({
      status: 409,
      message: 'Only an approved proposal can be applied.',
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('refuses to apply twice', async () => {
    const handler = vi.fn<ProposalApplyHandler>(async () => {});
    const { service, agent } = setup({ handlers: { task_triage: handler } });
    const row = await service.propose(agent, triage);
    await service.approve(actor('admin'), row.id);
    await service.apply(actor('admin'), row.id);
    expect((await refusal(service.apply(actor('admin'), row.id))).status).toBe(409);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('leaves the proposal approved when the handler fails, so it can be tried again', async () => {
    const handler = vi
      .fn<ProposalApplyHandler>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(undefined);
    const { service, agent, repo } = setup({ handlers: { task_triage: handler } });
    const row = await service.propose(agent, triage);
    await service.approve(actor('admin'), row.id);

    await expect(service.apply(actor('admin'), row.id)).rejects.toThrow('boom');
    expect(repo.rows.get(row.id)?.status).toBe('approved');
    expect((await service.apply(actor('admin'), row.id)).status).toBe('applied');
  });

  it('refuses when no handler is set up for the kind', async () => {
    const { service, agent } = setup();
    const row = await service.propose(agent, triage);
    await service.approve(actor('admin'), row.id);
    expect((await refusal(service.apply(actor('admin'), row.id))).status).toBe(409);
  });

  it('an agent account cannot apply', async () => {
    const handler = vi.fn<ProposalApplyHandler>(async () => {});
    const { service, agent } = setup({ handlers: { task_triage: handler } });
    const row = await service.propose(agent, triage);
    await service.approve(actor('admin'), row.id);
    const agentAsAdmin = { userId: AGENT, orgId: CAMP, role: 'admin' as const };
    expect((await refusal(service.apply(agentAsAdmin, row.id))).status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });
});
