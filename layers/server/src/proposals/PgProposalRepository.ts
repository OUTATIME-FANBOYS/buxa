import type { Pool } from 'pg';
import { withOrg } from '@buxa/db';
import type { Actor, ProposalKind, ProposalStatus } from '@buxa/domain';
import { recordAudit } from '../shared/audit/recordAudit';
import type {
  AgentCaller,
  AgentContext,
  NewProposal,
  ProposalAudit,
  ProposalRecord,
  ProposalRepository,
} from './ProposalRepository';

interface ProposalRow {
  id: string;
  org_id: string;
  agent_key: string;
  proposer_user_id: string;
  kind: ProposalKind;
  scope_type: 'project' | 'session';
  scope_id: string;
  status: ProposalStatus;
  payload: Record<string, unknown>;
  created_at: Date;
  expires_at: Date;
  decided_by: string | null;
  decided_at: Date | null;
  decision_note: string | null;
  applied_at: Date | null;
}

const COLUMNS = `id, org_id, agent_key, proposer_user_id, kind, scope_type, scope_id, status, payload, created_at, expires_at,
  decided_by, decided_at, decision_note, applied_at`;

const toRecord = (row: ProposalRow): ProposalRecord => ({
  id: row.id,
  orgId: row.org_id,
  agentKey: row.agent_key,
  proposerUserId: row.proposer_user_id,
  kind: row.kind,
  scopeType: row.scope_type,
  scopeId: row.scope_id,
  status: row.status,
  payload: row.payload,
  createdAt: row.created_at,
  expiresAt: row.expires_at,
  decidedBy: row.decided_by,
  decidedAt: row.decided_at,
  decisionNote: row.decision_note,
  appliedAt: row.applied_at,
});

/**
 * Postgres adapter for proposals (migration 0025). Every call runs in the signed-in user's camp transaction, so row-level security
 * and the guard triggers apply. The audit row for each change is written by recordAudit in the same transaction.
 */
export class PgProposalRepository implements ProposalRepository {
  constructor(private readonly pool: Pool) {}

  async agentContext(caller: AgentCaller): Promise<AgentContext> {
    return withOrg(this.pool, caller.userId, caller.orgId, async db => {
      const { rows } = await db.query<{ is_agent: boolean; agents_on: boolean }>(
        `SELECT public.current_user_is_agent() AS is_agent, COALESCE(public.agents_enabled_for_camp(), false) AS agents_on`,
      );

      return { isAgent: rows[0]?.is_agent === true, agentsEnabled: rows[0]?.agents_on === true };
    });
  }

  async signedInIsAgent(actor: Actor): Promise<boolean> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<{ is_agent: boolean }>('SELECT public.current_user_is_agent() AS is_agent');

      return rows[0]?.is_agent === true;
    });
  }

  async nameOf(actor: Actor): Promise<string> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<{ name: string }>('SELECT name FROM users WHERE id = $1', [actor.userId]);

      return rows[0]?.name ?? 'Unknown person';
    });
  }

  async insert(caller: AgentCaller, proposal: NewProposal, audit: ProposalAudit): Promise<ProposalRecord> {
    return withOrg(this.pool, caller.userId, caller.orgId, async db => {
      const { rows } = await db.query<ProposalRow>(
        `INSERT INTO proposals (id, org_id, agent_key, proposer_user_id, kind, scope_type, scope_id, status, payload, created_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'proposed', $8, $9, $10)
         RETURNING ${COLUMNS}`,
        [
          proposal.id,
          proposal.orgId,
          proposal.agentKey,
          proposal.proposerUserId,
          proposal.kind,
          proposal.scopeType,
          proposal.scopeId,
          JSON.stringify(proposal.payload),
          proposal.createdAt,
          proposal.expiresAt,
        ],
      );
      await recordAudit(db, {
        actor: { userId: audit.actorUserId, orgId: caller.orgId },
        action: audit.action,
        entity: 'proposal',
        entityId: proposal.id,
        data: audit.data,
      });

      return toRecord(rows[0]);
    });
  }

  async findById(actor: Pick<Actor, 'userId' | 'orgId'>, id: string): Promise<ProposalRecord | null> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<ProposalRow>(`SELECT ${COLUMNS} FROM proposals WHERE id = $1`, [id]);

      return rows[0] ? toRecord(rows[0]) : null;
    });
  }

  async list(
    actor: Pick<Actor, 'userId' | 'orgId'>,
    filter: { kind?: ProposalKind; status?: ProposalStatus },
  ): Promise<ProposalRecord[]> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<ProposalRow>(
        `SELECT ${COLUMNS} FROM proposals
          WHERE ($1::text IS NULL OR kind = $1) AND ($2::text IS NULL OR status = $2)
          ORDER BY created_at DESC, id`,
        [filter.kind ?? null, filter.status ?? null],
      );

      return rows.map(toRecord);
    });
  }

  async expire(actor: Pick<Actor, 'userId' | 'orgId'>, id: string, now: Date, audit: ProposalAudit): Promise<boolean> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rowCount } = await db.query(
        `UPDATE proposals SET status = 'expired' WHERE id = $1 AND status = 'proposed' AND expires_at < $2`,
        [id, now],
      );
      if ((rowCount ?? 0) !== 1) {
        return false;
      }
      await recordAudit(db, {
        actor: { userId: audit.actorUserId, orgId: actor.orgId },
        action: audit.action,
        entity: 'proposal',
        entityId: id,
        data: audit.data,
      });

      return true;
    });
  }

  async decide(
    actor: Actor,
    id: string,
    to: 'approved' | 'rejected',
    decision: { note: string | null; at: Date; audit: ProposalAudit },
  ): Promise<ProposalRecord | null> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<ProposalRow>(
        `UPDATE proposals
            SET status = $2, decided_by = $3, decided_at = $4, decision_note = $5
          WHERE id = $1 AND status = 'proposed'
          RETURNING ${COLUMNS}`,
        [id, to, actor.userId, decision.at, decision.note],
      );
      if (!rows[0]) {
        return null;
      }
      await recordAudit(db, {
        actor: { userId: decision.audit.actorUserId, orgId: actor.orgId },
        action: decision.audit.action,
        entity: 'proposal',
        entityId: id,
        data: decision.audit.data,
      });

      return toRecord(rows[0]);
    });
  }

  async applyLocked(
    actor: Actor,
    id: string,
    at: Date,
    perform: (proposal: ProposalRecord) => Promise<void>,
    audit: (proposal: ProposalRecord) => ProposalAudit,
  ): Promise<'applied' | 'not_approved' | 'not_found'> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      // The row lock makes a second apply wait, then see the row no longer approved. perform() runs its own transactions.
      const { rows } = await db.query<ProposalRow>(`SELECT ${COLUMNS} FROM proposals WHERE id = $1 FOR UPDATE`, [id]);
      if (!rows[0]) {
        return 'not_found';
      }
      const proposal = toRecord(rows[0]);
      if (proposal.status !== 'approved') {
        return 'not_approved';
      }
      await perform(proposal);
      await db.query(`UPDATE proposals SET status = 'applied', applied_at = $2 WHERE id = $1 AND status = 'approved'`, [
        id,
        at,
      ]);
      const entry = audit(proposal);
      await recordAudit(db, {
        actor: { userId: entry.actorUserId, orgId: actor.orgId },
        action: entry.action,
        entity: 'proposal',
        entityId: id,
        data: entry.data,
      });

      return 'applied';
    });
  }
}
