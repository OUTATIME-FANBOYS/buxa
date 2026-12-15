import type { Pool, PoolClient } from 'pg';
import { withOrg } from '@buxa/db';
import { isUuid, type Actor } from '@buxa/domain';
import { recordAudit } from '../shared/audit/recordAudit';
import { toIso } from '../people/pgRows';
import {
  ProjectInviteRefusedError,
  type AcceptingSession,
  type CampPerson,
  type ProjectInviteRecord,
  type ProjectInviteRefusalReason,
  type ProjectInviteRepository,
} from './ProjectInviteRepository';

interface InviteRow {
  id: string;
  board_id: string;
  person_id: string;
  email: string;
  name: string;
  created_at: Date;
  expires_at: Date;
  accepted_at: Date | null;
  cancelled_at: Date | null;
}

const INVITE_COLUMNS = `i.id, i.board_id, i.person_id, i.email,
  p.given_name || ' ' || p.family_name AS name, i.created_at, i.expires_at, i.accepted_at, i.cancelled_at`;

const toRecord = (row: InviteRow): ProjectInviteRecord => ({
  id: row.id,
  boardId: row.board_id,
  personId: row.person_id,
  email: row.email,
  name: row.name,
  createdAt: toIso(row.created_at),
  expiresAt: toIso(row.expires_at),
  acceptedAt: row.accepted_at ? toIso(row.accepted_at) : null,
  cancelledAt: row.cancelled_at ? toIso(row.cancelled_at) : null,
});

/** The constraint tags migration 0019 raises, mapped to the refusal they mean. */
const REFUSALS = new Map<string, ProjectInviteRefusalReason>([
  ['invite_unusable', 'unusable'],
  ['invite_wrong_camp', 'wrong_camp'],
  ['invite_wrong_email', 'wrong_email'],
  ['invite_already_linked', 'already_linked'],
]);

function refusalOf(error: unknown): ProjectInviteRefusalReason | null {
  if (typeof error === 'object' && error !== null && 'constraint' in error && typeof error.constraint === 'string') {
    return REFUSALS.get(error.constraint) ?? null;
  }

  return null;
}

/**
 * Postgres adapter for project invites (migration 0019). Only the token hash is passed in and stored. Row-level security limits every
 * write to a project the caller may invite to; accept runs in buxa_accept_project_invite, which checks the camp, the email and the person.
 */
export class PgProjectInviteRepository implements ProjectInviteRepository {
  constructor(private readonly pool: Pool) {}

  creatorOf(actor: Actor, boardId: string) {
    if (!isUuid(boardId)) {
      return Promise.resolve(null);
    }

    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<{ creator_id: string | null }>(
        `SELECT pm.person_id AS creator_id
           FROM boards b
           LEFT JOIN project_members pm ON pm.board_id = b.id AND pm.role = 'creator'
          WHERE b.id = $1 AND b.org_id = $2`,
        [boardId, actor.orgId],
      );

      return rows[0] ? { creatorId: rows[0].creator_id } : null;
    });
  }

  findPersonByEmail(actor: Actor, email: string): Promise<CampPerson | null> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<{ id: string; email: string; name: string; user_id: string | null }>(
        `SELECT id, email, given_name || ' ' || family_name AS name, user_id
           FROM people
          WHERE org_id = $1 AND lower(btrim(email)) = $2 AND archived_at IS NULL
          ORDER BY created_at, id LIMIT 1`,
        [actor.orgId, email],
      );
      const row = rows[0];

      return row ? { id: row.id, email: row.email, name: row.name, userId: row.user_id } : null;
    });
  }

  createPerson(
    actor: Actor,
    person: { email: string; givenName: string; familyName: string; phone: string; dateOfBirth: string },
  ): Promise<CampPerson> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO people (org_id, given_name, family_name, email, phone, date_of_birth)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [actor.orgId, person.givenName, person.familyName, person.email, person.phone, person.dateOfBirth],
      );

      return {
        id: rows[0].id,
        email: person.email,
        name: `${person.givenName} ${person.familyName}`,
        userId: null,
      };
    });
  }

  addMember(actor: Actor, boardId: string, userId: string): Promise<boolean> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rowCount } = await db.query(
        `INSERT INTO project_members (org_id, board_id, person_id, role, added_by)
         VALUES ($1, $2, $3, 'member', $4) ON CONFLICT (board_id, person_id) DO NOTHING`,
        [actor.orgId, boardId, userId, actor.userId],
      );

      return (rowCount ?? 0) > 0;
    });
  }

  createInvite(
    actor: Actor,
    input: { boardId: string; personId: string; email: string; tokenHash: Buffer; expiresAt: Date },
  ): Promise<ProjectInviteRecord> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO project_invites (org_id, board_id, person_id, email, token_hash, created_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [actor.orgId, input.boardId, input.personId, input.email, input.tokenHash, actor.userId, input.expiresAt],
      );
      const record = await this.readOne(db, rows[0].id);
      await recordAudit(db, {
        actor,
        action: 'project.invite',
        entity: 'board',
        entityId: input.boardId,
        data: {},
      });

      return record;
    });
  }

  resendInvite(
    actor: Actor,
    input: { boardId: string; inviteId: string; tokenHash: Buffer; expiresAt: Date },
  ): Promise<ProjectInviteRecord | null> {
    if (!isUuid(input.inviteId)) {
      return Promise.resolve(null);
    }

    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<{ id: string }>(
        `UPDATE project_invites SET token_hash = $3, expires_at = $4
          WHERE id = $1 AND board_id = $2 AND accepted_at IS NULL AND cancelled_at IS NULL
          RETURNING id`,
        [input.inviteId, input.boardId, input.tokenHash, input.expiresAt],
      );
      if (!rows[0]) {
        return null;
      }
      await recordAudit(db, {
        actor,
        action: 'project.invite_resend',
        entity: 'board',
        entityId: input.boardId,
        data: {},
      });

      return this.readOne(db, rows[0].id);
    });
  }

  cancelInvite(actor: Actor, input: { boardId: string; inviteId: string }): Promise<boolean> {
    if (!isUuid(input.inviteId)) {
      return Promise.resolve(false);
    }

    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rowCount } = await db.query(
        `UPDATE project_invites SET cancelled_at = now()
          WHERE id = $1 AND board_id = $2 AND accepted_at IS NULL AND cancelled_at IS NULL AND expires_at > now()`,
        [input.inviteId, input.boardId],
      );
      if (!rowCount) {
        return false;
      }
      await recordAudit(db, {
        actor,
        action: 'project.invite_cancel',
        entity: 'board',
        entityId: input.boardId,
        data: {},
      });

      return true;
    });
  }

  listInvites(actor: Actor, boardId: string): Promise<ProjectInviteRecord[]> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<InviteRow>(
        `SELECT ${INVITE_COLUMNS} FROM project_invites i JOIN people p ON p.org_id = i.org_id AND p.id = i.person_id
          WHERE i.org_id = $1 AND i.board_id = $2 ORDER BY i.created_at DESC, i.id`,
        [actor.orgId, boardId],
      );

      return rows.map(toRecord);
    });
  }

  async accept(session: AcceptingSession, tokenHash: Buffer): Promise<{ orgId: string; boardId: string }> {
    try {
      return await withOrg(this.pool, session.userId, session.orgId, async db => {
        const { rows } = await db.query<{ org_id: string; board_id: string }>(
          'SELECT accepted_org_id AS org_id, accepted_board_id AS board_id FROM buxa_accept_project_invite($1)',
          [tokenHash],
        );

        return { orgId: rows[0].org_id, boardId: rows[0].board_id };
      });
    } catch (error) {
      const reason = refusalOf(error);
      if (reason) {
        throw new ProjectInviteRefusedError(reason);
      }
      throw error;
    }
  }

  private async readOne(db: PoolClient, inviteId: string): Promise<ProjectInviteRecord> {
    const { rows } = await db.query<InviteRow>(
      `SELECT ${INVITE_COLUMNS} FROM project_invites i JOIN people p ON p.org_id = i.org_id AND p.id = i.person_id WHERE i.id = $1`,
      [inviteId],
    );

    return toRecord(rows[0]);
  }
}
