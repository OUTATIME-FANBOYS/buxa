import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { migrate, withOrg } from '@buxa/db';
import type { Actor } from '@buxa/domain';
import { createProposalService, type ProposalService } from '../createProposalService';
import { PgProposalRepository } from '../PgProposalRepository';

const url = process.env.DATABASE_URL;
const DAY = 24 * 60 * 60 * 1000;

/*
 * The proposal service on the real database (migration 0025): the request role, the row-level security and the guard triggers, and
 * the audit rows written in the same transaction as each change. Needs DATABASE_URL.
 */
describe.skipIf(!url)('proposal service on Postgres', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  let camp = '';
  let owner = '';
  let admin = '';
  let staff = '';
  let agent = '';
  let board = '';

  const serviceAt = (when: Date): ProposalService =>
    createProposalService({ repo: new PgProposalRepository(pool), now: () => when, newId: randomUUID });
  const personOf = (userId: string, role: Actor['role']): Actor => ({ userId, orgId: camp, role });

  beforeAll(async () => {
    await migrate(pool);
    camp = (
      await pool.query<{ id: string }>(
        `INSERT INTO orgs (name, slug, timezone) VALUES ('Service camp', $1, 'UTC') RETURNING id`,
        [`svc-${tag}`],
      )
    ).rows[0].id;
    const user = async (label: string, isAgent = false) =>
      (
        await pool.query<{ id: string }>(`INSERT INTO users (email, name, is_agent) VALUES ($1, $2, $3) RETURNING id`, [
          `${label}-${tag}@svc.test`,
          label === 'admin' ? 'Ada Admin' : label,
          isAgent,
        ])
      ).rows[0].id;
    owner = await user('owner');
    admin = await user('admin');
    staff = await user('staff');
    agent = await user('triage', true);
    await pool.query(
      `INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'admin'), ($1, $4, 'staff')`,
      [camp, owner, admin, staff],
    );
    board = randomUUID();
    await pool.query(`INSERT INTO boards (id, org_id, name, created_by) VALUES ($1, $2, 'Svc board', $3)`, [
      board,
      camp,
      owner,
    ]);
    await pool.query(
      `INSERT INTO project_members (org_id, board_id, person_id, role, access) VALUES ($1, $2, $3, 'creator', 'edit')`,
      [camp, board, owner],
    );
    // The camp owner switches agents on; the database refuses anyone else.
    await withOrg(pool, owner, camp, db => db.query(`UPDATE orgs SET agents_enabled = true WHERE id = $1`, [camp]));
  });

  afterAll(async () => {
    await pool.end();
  });

  it('propose, approve and apply run through the real database, with the audit rows written', async () => {
    const handler = vi.fn(async () => {});
    const service = createProposalService({
      repo: new PgProposalRepository(pool),
      handlers: { task_triage: handler },
      now: () => new Date(),
      newId: randomUUID,
    });
    const created = await service.propose(
      { userId: agent, orgId: camp },
      {
        agentKey: 'triage',
        kind: 'task_triage',
        scopeId: board,
        payload: { columnId: 'todo' },
      },
    );
    expect(created.status).toBe('proposed');

    const approved = await service.approve(personOf(admin, 'admin'), created.id, 'Good');
    expect(approved.status).toBe('approved');
    expect(approved.decidedBy).toBe(admin);

    const applied = await service.apply(personOf(admin, 'admin'), created.id);
    expect(applied.status).toBe('applied');
    expect(handler).toHaveBeenCalledTimes(1);

    const audit = await pool.query<{ action: string; actor_id: string; data: Record<string, unknown> }>(
      `SELECT action, actor_id, data FROM audit_log WHERE entity = 'proposal' AND entity_id = $1 ORDER BY id`,
      [created.id],
    );
    expect(audit.rows.map(r => r.action)).toEqual(['proposal.created', 'proposal.approved', 'proposal.applied']);
    expect(audit.rows[0].actor_id).toBe(agent);
    expect(audit.rows[1].actor_id).toBe(admin);
    expect(audit.rows[1].data).toEqual(expect.objectContaining({ decided_by_name: 'Ada Admin', agent_user_id: agent }));
  });

  it('a staff member cannot approve, and the refusal leaves the proposal proposed', async () => {
    const service = serviceAt(new Date());
    const created = await service.propose(
      { userId: agent, orgId: camp },
      {
        agentKey: 'triage',
        kind: 'task_triage',
        scopeId: board,
        payload: {},
      },
    );
    // Row-level security hides the proposal from staff, so the service reads it as not found.
    await expect(service.approve(personOf(staff, 'staff'), created.id)).rejects.toMatchObject({ statusCode: 404 });
    const row = await pool.query<{ status: string }>('SELECT status FROM proposals WHERE id = $1', [created.id]);
    expect(row.rows[0].status).toBe('proposed');
  });

  it('a proposal read after 14 days is expired, and the expiry is recorded', async () => {
    const past = new Date(Date.now() - 20 * DAY);
    const created = await serviceAt(past).propose(
      { userId: agent, orgId: camp },
      {
        agentKey: 'triage',
        kind: 'task_triage',
        scopeId: board,
        payload: {},
      },
    );
    const read = await serviceAt(new Date()).get(personOf(admin, 'admin'), created.id);
    expect(read.status).toBe('expired');
    await expect(serviceAt(new Date()).approve(personOf(admin, 'admin'), created.id)).rejects.toMatchObject({
      statusCode: 409,
    });
    const audit = await pool.query(`SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'proposal.expired'`, [
      created.id,
    ]);
    expect(audit.rowCount).toBe(1);
  });
});
