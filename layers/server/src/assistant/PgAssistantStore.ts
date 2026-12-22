import type { Pool } from 'pg';
import { withOrg } from '@buxa/db';
import { recordAudit } from '../shared/audit/recordAudit';
import type { AuditData } from '../shared/audit/types';
import type {
  AssistantAudit,
  AssistantAuditEntry,
  AssistantActivity,
  RoleSwitches,
  AssistantCaller,
  DraftPatch,
  DraftRecord,
  DraftStatus,
  DraftStore,
  KillSwitchStore,
} from './types';

/**
 * Postgres adapters for the assistant. Every call runs in the person's tenant transaction, so row-level security on assistant_drafts
 * and orgs applies: a person sees only their own drafts, in their own camp.
 */

interface DraftRow {
  id: string;
  org_id: string;
  user_id: string;
  request_text: string;
  tool: string;
  args: Record<string, unknown>;
  preview: { summary: string; current: unknown; next: unknown };
  status: DraftStatus;
  created_at: Date;
  expires_at: Date;
  decided_at: Date | null;
  decision_args: Record<string, unknown> | null;
  result_id: string | null;
}

const COLUMNS = `id, org_id, user_id, request_text, tool, args, preview, status, created_at, expires_at, decided_at, decision_args, result_id`;

function fromRow(row: DraftRow): DraftRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    userId: row.user_id,
    requestText: row.request_text,
    tool: row.tool,
    args: row.args,
    summary: row.preview.summary,
    current: row.preview.current,
    next: row.preview.next,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    decidedAt: row.decided_at,
    decisionArgs: row.decision_args,
    resultId: row.result_id,
  };
}

export class PgDraftStore implements DraftStore {
  constructor(private readonly pool: Pool) {}

  async insert(draft: DraftRecord): Promise<void> {
    await withOrg(this.pool, draft.userId, draft.orgId, db =>
      db.query(
        `INSERT INTO assistant_drafts (id, org_id, user_id, request_text, tool, args, preview, status, created_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          draft.id,
          draft.orgId,
          draft.userId,
          draft.requestText,
          draft.tool,
          JSON.stringify(draft.args),
          JSON.stringify({ summary: draft.summary, current: draft.current, next: draft.next }),
          draft.status,
          draft.createdAt,
          draft.expiresAt,
        ],
      ),
    );
  }

  async find(caller: AssistantCaller, draftId: string): Promise<DraftRecord | null> {
    return withOrg(this.pool, caller.userId, caller.orgId, async db => {
      const { rows } = await db.query<DraftRow>(`SELECT ${COLUMNS} FROM assistant_drafts WHERE id = $1`, [draftId]);

      return rows[0] ? fromRow(rows[0]) : null;
    });
  }

  async transition(caller: AssistantCaller, draftId: string, from: DraftStatus, patch: DraftPatch): Promise<boolean> {
    return withOrg(this.pool, caller.userId, caller.orgId, async db => {
      const { rowCount } = await db.query(
        `UPDATE assistant_drafts
            SET status = $3,
                decided_at = $4,
                decision_args = COALESCE($5::jsonb, decision_args),
                result_id = COALESCE($6, result_id)
          WHERE id = $1 AND status = $2`,
        [
          draftId,
          from,
          patch.status,
          patch.at,
          patch.decisionArgs === undefined || patch.decisionArgs === null ? null : JSON.stringify(patch.decisionArgs),
          patch.resultId ?? null,
        ],
      );

      return (rowCount ?? 0) === 1;
    });
  }
}

export class PgKillSwitchStore implements KillSwitchStore {
  constructor(private readonly pool: Pool) {}

  async isEnabled(caller: AssistantCaller): Promise<boolean> {
    return withOrg(this.pool, caller.userId, caller.orgId, async db => {
      const { rows } = await db.query<{ assistant_enabled: boolean }>(
        'SELECT assistant_enabled FROM orgs WHERE id = $1',
        [caller.orgId],
      );

      return rows[0]?.assistant_enabled ?? false;
    });
  }

  /** The database trigger on orgs refuses this for anyone but the owner, whatever the service has checked. */
  async setEnabled(caller: AssistantCaller, enabled: boolean): Promise<void> {
    await withOrg(this.pool, caller.userId, caller.orgId, db =>
      db.query('UPDATE orgs SET assistant_enabled = $1 WHERE id = $2', [enabled, caller.orgId]),
    );
  }

  async roles(caller: AssistantCaller): Promise<RoleSwitches> {
    return withOrg(this.pool, caller.userId, caller.orgId, async db => {
      const { rows } = await db.query<{ assistant_admins: boolean; assistant_teachers: boolean }>(
        'SELECT assistant_admins, assistant_teachers FROM orgs WHERE id = $1',
        [caller.orgId],
      );

      return { admins: rows[0]?.assistant_admins ?? false, teachers: rows[0]?.assistant_teachers ?? false };
    });
  }

  async setRoles(caller: AssistantCaller, roles: RoleSwitches): Promise<void> {
    await withOrg(this.pool, caller.userId, caller.orgId, db =>
      db.query('UPDATE orgs SET assistant_admins = $1, assistant_teachers = $2 WHERE id = $3', [
        roles.admins,
        roles.teachers,
        caller.orgId,
      ]),
    );
  }
}

/**
 * The names withheld from the model: everyone who is a camper, participant or guardian, belongs to a household, or has no role
 * (so only people who are purely staff are left out), and every emergency contact. Archived people included.
 */
export function pgKnownNames(pool: Pool): (caller: AssistantCaller) => Promise<string[]> {
  return caller =>
    withOrg(pool, caller.userId, caller.orgId, async db => {
      const { rows } = await db.query<{ name: string }>(
        `SELECT p.given_name || ' ' || p.family_name AS name
           FROM people p
          WHERE p.org_id = $1
            AND (EXISTS (SELECT 1 FROM household_members h WHERE h.org_id = p.org_id AND h.person_id = p.id)
                 OR EXISTS (SELECT 1 FROM person_roles r
                             WHERE r.org_id = p.org_id AND r.person_id = p.id
                               AND r.role IN ('camper', 'participant', 'guardian'))
                 OR NOT EXISTS (SELECT 1 FROM person_roles r WHERE r.org_id = p.org_id AND r.person_id = p.id))
         UNION
         SELECT emergency_contact_name FROM people WHERE org_id = $1 AND emergency_contact_name IS NOT NULL`,
        [caller.orgId],
      );

      return rows.map(row => row.name);
    });
}

/** The audit row's data holds flat values only, so the draft is written as JSON text. */
function flatten(entry: AssistantAuditEntry): AuditData {
  const { data } = entry;
  if (!('decision' in data)) {
    return {
      via: data.via,
      tool: data.tool,
      recordIds: data.recordIds,
      returned: data.returned,
      total: data.total,
      truncated: data.truncated,
      cursorAfter: data.cursorAfter,
      fieldsDropped: data.fieldsDropped,
    };
  }

  return {
    via: data.via,
    request: data.request,
    tool: data.tool,
    draft: data.draft ? JSON.stringify(data.draft) : null,
    decision: data.decision,
    reason: data.reason,
    result: data.result,
    ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
  };
}

export class PgAssistantAudit implements AssistantAudit {
  constructor(private readonly pool: Pool) {}

  async activity(caller: AssistantCaller): Promise<AssistantActivity[]> {
    return withOrg(this.pool, caller.userId, caller.orgId, async db => {
      const { rows } = await db.query<{ at: Date; person: string | null; action: string; result: string | null }>(
        `SELECT a.at, u.name AS person, a.action, a.data->>'result' AS result
           FROM audit_log a
           LEFT JOIN users u ON u.id = a.actor_id
          WHERE a.org_id = $1 AND a.action IN ('assistant.create_session', 'assistant.discard', 'assistant.undo')
          ORDER BY a.at DESC
          LIMIT 20`,
        [caller.orgId],
      );

      return rows.map(row => ({
        at: row.at.toISOString(),
        person: row.person ?? 'A camp member',
        action: row.action,
        result: row.result ?? '',
      }));
    });
  }

  async record(entry: AssistantAuditEntry): Promise<void> {
    await withOrg(this.pool, entry.actor.userId, entry.actor.orgId, db =>
      recordAudit(db, {
        actor: { userId: entry.actor.userId, orgId: entry.actor.orgId },
        action: entry.action,
        entity: 'assistant',
        entityId: entry.entityId,
        data: flatten(entry),
      }),
    );
  }
}
