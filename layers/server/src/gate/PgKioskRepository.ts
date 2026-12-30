import type { Pool, PoolClient } from 'pg';
import { withOrg } from '@buxa/db';
import type { KioskChildLine } from '@buxa/shared';
import { recordAudit } from '../shared/audit/recordAudit';
import type { SealedToken } from '../credentials/badgeCipher';
import type { GateCheckInOutcome, GateScope } from './GateRepository';
import type {
  KioskIssueOutcome,
  KioskLink,
  KioskLinkRow,
  KioskRedeemOutcome,
  KioskRepository,
  KioskSession,
} from './KioskRepository';

/** A live session that has not ended, in camp time. The same rule as buxa_kiosk_link_live. */
const SESSIONS = `
  SELECT s.id, s.name,
         (now() AT TIME ZONE o.timezone)::date <= COALESCE(
           s.ends_on,
           (SELECT max((m.ends_at AT TIME ZONE o.timezone)::date) FROM class_meetings m
             WHERE m.org_id = s.org_id AND m.session_id = s.id AND m.status = 'active'),
           (now() AT TIME ZONE o.timezone)::date) AS open
    FROM sessions s JOIN orgs o ON o.id = s.org_id
   WHERE s.org_id = $1 AND s.status = 'live' AND s.archived_at IS NULL AND o.archived_at IS NULL`;

async function revoke(db: PoolClient, scope: GateScope, where: 'id' | 'session_id', value: string, at: Date) {
  const { rows } = await db.query<{ id: string; session_id: string }>(
    `UPDATE kiosk_links SET revoked_at = $3, revoked_by = $4
      WHERE org_id = $1 AND ${where} = $2 AND revoked_at IS NULL
      RETURNING id, session_id`,
    [scope.orgId, value, at, scope.userId],
  );
  for (const row of rows) {
    await recordAudit(db, {
      actor: { userId: scope.userId, orgId: scope.orgId },
      action: 'kiosk.link_revoke',
      entity: 'kiosk_link',
      entityId: row.id,
      data: { sessionId: row.session_id },
    });
  }

  return rows.length > 0;
}

/**
 * Postgres adapter for the kiosk. The tablet's and the phone's calls have no user and no camp, so they reach the database only
 * through the definer functions. The staff calls run under withOrg, so row-level security decides.
 */
export class PgKioskRepository implements KioskRepository {
  constructor(private readonly pool: Pool) {}

  private public<R extends object>(sql: string, values: unknown[]): Promise<R[]> {
    return withOrg(this.pool, null, null, async db => (await db.query<R>(sql, values)).rows);
  }

  async linkForHash(kioskHash: Buffer): Promise<KioskLink | null> {
    const [row] = await this.public<{
      link_id: string;
      org_id: string;
      camp_name: string;
      session_id: string;
      session_name: string;
    }>(`SELECT link_id, org_id, camp_name, session_id, session_name FROM buxa_kiosk_link_v1($1, 'kiosk')`, [kioskHash]);

    return row
      ? {
          linkId: row.link_id,
          orgId: row.org_id,
          campName: row.camp_name,
          sessionId: row.session_id,
          sessionName: row.session_name,
        }
      : null;
  }

  async issueCode(input: {
    phoneHash: Buffer;
    deviceHash: Buffer;
    codeHash: Buffer;
    ttlSeconds: number;
  }): Promise<KioskIssueOutcome> {
    const [row] = await this.public<{ outcome: KioskIssueOutcome }>(
      'SELECT buxa_kiosk_issue_code_v1($1, $2, $3, $4) AS outcome',
      [input.phoneHash, input.deviceHash, input.codeHash, input.ttlSeconds],
    );

    return row?.outcome ?? 'refused';
  }

  async redeem(input: {
    kioskHash: Buffer;
    codeHash: Buffer;
    grantHash: Buffer;
    addressKey: string;
  }): Promise<KioskRedeemOutcome> {
    const [row] = await this.public<{ outcome: KioskRedeemOutcome }>(
      'SELECT buxa_kiosk_redeem_v1($1, $2, $3, $4) AS outcome',
      [input.kioskHash, input.codeHash, input.grantHash, input.addressKey],
    );

    return row?.outcome ?? 'refused';
  }

  async children(kioskHash: Buffer, grantHash: Buffer): Promise<KioskChildLine[]> {
    const rows = await this.public<{
      person_id: string;
      given_name: string;
      family_initial: string;
      on_site: boolean;
    }>('SELECT person_id, given_name, family_initial, on_site FROM buxa_kiosk_children_v1($1, $2)', [
      kioskHash,
      grantHash,
    ]);

    return rows.map(r => ({
      personId: r.person_id,
      givenName: r.given_name,
      familyInitial: r.family_initial,
      onSite: r.on_site,
    }));
  }

  async checkIn(
    kioskHash: Buffer,
    grantHash: Buffer,
    input: { personId: string; at: Date },
  ): Promise<GateCheckInOutcome> {
    const [row] = await this.public<{ outcome: GateCheckInOutcome }>(
      'SELECT buxa_kiosk_check_in_v1($1, $2, $3, $4) AS outcome',
      [kioskHash, grantHash, input.personId, input.at],
    );

    return row?.outcome ?? 'refused';
  }

  async close(kioskHash: Buffer, grantHash: Buffer): Promise<void> {
    await this.public('SELECT buxa_kiosk_close_v1($1, $2)', [kioskHash, grantHash]);
  }

  sessions(scope: GateScope): Promise<KioskSession[]> {
    return withOrg(this.pool, scope.userId, scope.orgId, async db => {
      const { rows } = await db.query<KioskSession>(`${SESSIONS} ORDER BY s.starts_on, s.name`, [scope.orgId]);

      return rows;
    });
  }

  links(scope: GateScope): Promise<KioskLinkRow[]> {
    return withOrg(this.pool, scope.userId, scope.orgId, async db => {
      const { rows } = await db.query<{
        id: string;
        session_id: string;
        created_at: Date;
        token_ciphertext: Buffer;
        token_iv: Buffer;
        token_auth_tag: Buffer;
      }>(
        `SELECT id, session_id, created_at, token_ciphertext, token_iv, token_auth_tag
           FROM kiosk_links WHERE org_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`,
        [scope.orgId],
      );

      return rows.map(r => ({
        linkId: r.id,
        sessionId: r.session_id,
        createdAt: r.created_at,
        sealed: { ciphertext: r.token_ciphertext, iv: r.token_iv, authTag: r.token_auth_tag },
      }));
    });
  }

  createLink(
    scope: GateScope,
    input: { sessionId: string; kioskHash: Buffer; phoneHash: Buffer; sealed: SealedToken; at: Date },
  ): Promise<boolean> {
    return withOrg(this.pool, scope.userId, scope.orgId, async db => {
      const { rows } = await db.query<KioskSession>(`${SESSIONS} AND s.id = $2`, [scope.orgId, input.sessionId]);
      if (!rows[0]?.open) {
        return false;
      }
      await revoke(db, scope, 'session_id', input.sessionId, input.at);
      const inserted = await db.query<{ id: string }>(
        `INSERT INTO kiosk_links (org_id, session_id, kiosk_hash, phone_hash, token_ciphertext, token_iv, token_auth_tag, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [
          scope.orgId,
          input.sessionId,
          input.kioskHash,
          input.phoneHash,
          input.sealed.ciphertext,
          input.sealed.iv,
          input.sealed.authTag,
          scope.userId,
        ],
      );
      await recordAudit(db, {
        actor: { userId: scope.userId, orgId: scope.orgId },
        action: 'kiosk.link_create',
        entity: 'kiosk_link',
        entityId: inserted.rows[0].id,
        data: { sessionId: input.sessionId },
      });

      return true;
    });
  }

  revokeLink(scope: GateScope, linkId: string, at: Date): Promise<boolean> {
    return withOrg(this.pool, scope.userId, scope.orgId, db => revoke(db, scope, 'id', linkId, at));
  }
}
