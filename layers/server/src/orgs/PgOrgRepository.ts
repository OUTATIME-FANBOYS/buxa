import type { Pool } from 'pg';
import type { CreatedOrg, Member, NewOrgInput, Org, OrgPatchInput, OrgSummary } from '@buxa/contracts';
import { errorMessage, isUniqueViolation, withOrg } from '@buxa/db';
import { familyGaps, isUuid, type Actor, type Role } from '@buxa/domain';
import { guardedChildSql, guardianMarkSql } from '../guardian/familyRuleSql';
import { recordAudit } from '../shared/audit/recordAudit';
import { nullableIso } from '../people/pgRows';
import { badRequest, conflict, forbidden } from '../shared/http/errors';
import { OrgNotFoundError, SlugTakenError, type ArchivedCampRecord, type OrgRepository } from './OrgRepository';

interface OrgRow {
  id: string;
  name: string;
  slug: string;
  created_at: Date;
  member_count: number;
  timezone: string;
  hold_minutes: number | null;
}

export class PgOrgRepository implements OrgRepository {
  constructor(private readonly pool: Pool) {}

  /**
   * The organisation does not exist yet, so row-level security cannot scope this write. buxa_create_org
   * creates the organisation, its owner membership and the audit row in one statement, as the request role.
   */
  async createWithOwner(input: NewOrgInput, ownerId: string): Promise<CreatedOrg> {
    try {
      const { rows } = await withOrg(this.pool, ownerId, null, db =>
        db.query<OrgSummary>(
          'SELECT org_id AS id, org_name AS name, org_slug AS slug FROM buxa_create_org($1, $2, $3)',
          [input.name, input.slug, input.timezone],
        ),
      );

      return { ...rows[0], role: 'owner' };
    } catch (error) {
      throw isUniqueViolation(error) ? new SlugTakenError() : error;
    }
  }

  get(userId: string, orgId: string): Promise<Org> {
    return withOrg(this.pool, userId, orgId, async db => {
      const { rows } = await db.query<OrgRow>(
        `SELECT id, name, slug, timezone, hold_minutes, created_at, (SELECT count(*)::int FROM org_members WHERE removed_at IS NULL) AS member_count FROM orgs`,
      );
      if (!rows[0]) {
        throw new OrgNotFoundError();
      }
      const row = rows[0];

      return {
        id: row.id,
        name: row.name,
        slug: row.slug,
        createdAt: row.created_at.toISOString(),
        memberCount: row.member_count,
        timezone: row.timezone,
        holdMinutes: row.hold_minutes,
      };
    });
  }

  rename(actor: Actor, input: OrgPatchInput): Promise<OrgSummary> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<OrgSummary>(`UPDATE orgs SET name = $1 WHERE id = $2 RETURNING id, name, slug`, [
        input.name,
        actor.orgId,
      ]);
      if (!rows[0]) {
        throw new OrgNotFoundError();
      }
      await recordAudit(db, {
        actor,
        action: 'org.update',
        entity: 'org',
        entityId: actor.orgId,
        data: { name: input.name },
      });

      return rows[0];
    });
  }

  /**
   * Reads the zone it replaces and writes the new one in the same transaction, so the audit row holds both. The row policy lets
   * only an admin or the owner update the camp; the grant lets the request role change `timezone`.
   */
  setTimeZone(actor: Actor, timezone: string): Promise<void> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows: before } = await db.query<{ timezone: string }>('SELECT timezone FROM orgs WHERE id = $1', [
        actor.orgId,
      ]);
      if (!before[0]) {
        throw new OrgNotFoundError();
      }
      const previous = before[0].timezone;
      if (previous === timezone) {
        return;
      }
      const { rows } = await db.query<{ id: string }>('UPDATE orgs SET timezone = $1 WHERE id = $2 RETURNING id', [
        timezone,
        actor.orgId,
      ]);
      if (!rows[0]) {
        throw new OrgNotFoundError();
      }
      await recordAudit(db, {
        actor,
        action: 'camp.timezone_change',
        entity: 'org',
        entityId: actor.orgId,
        data: { from: previous, to: timezone },
      });
    });
  }

  /**
   * The camp's seat hold length. The database checks the range and the row policy lets only an admin or the
   * owner update it. A refused update changes no row, so it is reported as the camp not being visible to the caller.
   */
  async setHoldMinutes(actor: Actor, minutes: number | null): Promise<void> {
    try {
      await withOrg(this.pool, actor.userId, actor.orgId, async db => {
        const { rows } = await db.query<{ id: string }>(
          `UPDATE orgs SET hold_minutes = $1 WHERE id = $2 RETURNING id`,
          [minutes, actor.orgId],
        );
        if (!rows[0]) {
          throw new OrgNotFoundError();
        }
        await recordAudit(db, {
          actor,
          action: 'org.update',
          entity: 'org',
          entityId: actor.orgId,
          data: { holdMinutes: minutes },
        });
      });
    } catch (error) {
      throw isHoldMinutesViolation(error)
        ? badRequest('Enter between 5 and 60 minutes, or leave it empty for the default.')
        : error;
    }
  }

  memberNames(userId: string, orgId: string, memberIds: readonly string[]): Promise<{ id: string; name: string }[]> {
    const ids = memberIds.filter(isUuid);
    if (ids.length === 0) {
      return Promise.resolve([]);
    }

    return withOrg(this.pool, userId, orgId, async db => {
      const { rows } = await db.query<{ id: string; name: string }>(
        `SELECT u.id, u.name FROM org_members m JOIN users u ON u.id = m.user_id WHERE m.user_id = ANY($1::uuid[])`,
        [ids],
      );

      return rows;
    });
  }

  listMembers(userId: string, orgId: string): Promise<Member[]> {
    return withOrg(this.pool, userId, orgId, async db => {
      const { rows } = await db.query<{
        id: string;
        name: string;
        email: string;
        role: Role;
        expires_at: Date | null;
        instructor: boolean;
        person_roles: string[];
        person_id: string | null;
        family_sign_in: boolean;
        family_guardian_mark: boolean;
        family_child: boolean;
      }>(
        `SELECT u.id, u.name, COALESCE(buxa_member_email(u.id), '') AS email, m.role, m.expires_at,
                EXISTS (SELECT 1 FROM people p JOIN person_roles r ON r.org_id = p.org_id AND r.person_id = p.id
                         WHERE p.org_id = m.org_id AND p.user_id = m.user_id AND r.role = 'instructor') AS instructor,
                COALESCE((SELECT array_agg(r.role::text ORDER BY r.role::text) FROM people p JOIN person_roles r ON r.org_id = p.org_id AND r.person_id = p.id
                           WHERE p.org_id = m.org_id AND p.user_id = m.user_id), '{}') AS person_roles,
                (SELECT p.id FROM people p WHERE p.org_id = m.org_id AND p.user_id = m.user_id LIMIT 1) AS person_id,
                linked.person_id IS NOT NULL AS family_sign_in,
                ${guardianMarkSql('fam.person_id')} AS family_guardian_mark,
                ${guardedChildSql('fam.person_id')} AS family_child
           FROM org_members m JOIN users u ON u.id = m.user_id
           LEFT JOIN LATERAL (
             SELECT gl.person_id FROM guardian_logins gl
               JOIN people me ON me.org_id = gl.org_id AND me.id = gl.person_id AND me.archived_at IS NULL
              WHERE gl.org_id = m.org_id AND gl.user_id = m.user_id
           ) linked ON true
           -- With no family sign-in yet, the household is read from the member's own person, to say what else is missing.
           CROSS JOIN LATERAL (
             SELECT COALESCE(linked.person_id, (SELECT p.id FROM people p WHERE p.org_id = m.org_id AND p.user_id = m.user_id
                                                   AND p.archived_at IS NULL LIMIT 1)) AS person_id
           ) fam
          WHERE m.removed_at IS NULL
          ORDER BY u.name`,
      );

      return rows.map(r => ({
        id: r.id,
        name: r.name,
        email: r.email,
        role: r.role,
        instructor: r.instructor,
        personRoles: r.person_roles,
        personId: r.person_id,
        familyMissing: familyGaps({
          signIn: r.family_sign_in,
          guardianMark: r.family_guardian_mark,
          child: r.family_child,
        }),
        expiresAt: nullableIso(r.expires_at),
      }));
    });
  }

  /** buxa_set_member_expiry checks the actor's role and the owner rule, and writes the audit row. */
  async setMemberExpiry(actor: Actor, userId: string, expiresAt: string | null): Promise<void> {
    try {
      await withOrg(this.pool, actor.userId, actor.orgId, db =>
        db.query('SELECT buxa_set_member_expiry($1, $2, $3)', [actor.orgId, userId, expiresAt]),
      );
    } catch (error) {
      throw mapCampFunctionError(error);
    }
  }

  /** buxa_remove_member checks the actor, the rank and last-owner rules, revokes access and writes the audit row. */
  async removeMember(actor: Actor, userId: string): Promise<void> {
    try {
      await withOrg(this.pool, actor.userId, actor.orgId, db =>
        db.query('SELECT buxa_remove_member($1, $2)', [actor.orgId, userId]),
      );
    } catch (error) {
      throw mapCampFunctionError(error);
    }
  }

  /**
   * buxa_change_member_role checks the signed-in actor's role, the rank rules, the last owner and the archive,
   * and writes the audit row. The actor is read from the session inside the function, so only the camp, the person and the role are sent.
   */
  async changeMemberRole(actor: Actor, userId: string, role: Role): Promise<void> {
    try {
      await withOrg(this.pool, actor.userId, actor.orgId, db =>
        db.query('SELECT buxa_change_member_role($1, $2, $3)', [actor.orgId, userId, role]),
      );
    } catch (error) {
      throw mapCampFunctionError(error);
    }
  }

  /** buxa_archive_camp checks the owner role, refuses an archived camp and writes the audit row in one statement. */
  async archive(actor: Actor): Promise<{ archivedAt: string }> {
    try {
      return await withOrg(this.pool, actor.userId, actor.orgId, async db => {
        const { rows } = await db.query<{ archived_at: Date }>('SELECT buxa_archive_camp($1) AS archived_at', [
          actor.orgId,
        ]);

        return { archivedAt: rows[0].archived_at.toISOString() };
      });
    } catch (error) {
      throw mapCampFunctionError(error);
    }
  }

  /** buxa_unarchive_camp checks the owner role, refuses a camp that is not archived and writes the audit row. */
  async unarchive(actor: Actor): Promise<void> {
    try {
      await withOrg(this.pool, actor.userId, actor.orgId, db =>
        db.query('SELECT buxa_unarchive_camp($1)', [actor.orgId]),
      );
    } catch (error) {
      throw mapCampFunctionError(error);
    }
  }

  /** buxa_delete_camp checks the owner role and the exact name, then deletes the camp; the rows go with it. */
  async deleteCamp(actor: Actor, confirmName: string): Promise<void> {
    try {
      await withOrg(this.pool, actor.userId, actor.orgId, db =>
        db.query('SELECT buxa_delete_camp($1, $2)', [actor.orgId, confirmName]),
      );
    } catch (error) {
      throw mapCampFunctionError(error);
    }
  }

  /** buxa_archived_camps_of runs as the function owner, because the camp is not the current one. */
  archivedCampsOf(userId: string): Promise<ArchivedCampRecord[]> {
    return withOrg(this.pool, userId, null, async db => {
      const { rows } = await db.query<{ id: string; name: string; archived_at: Date; role: Role }>(
        'SELECT camp_id AS id, camp_name AS name, camp_archived_at AS archived_at, camp_role AS role FROM buxa_archived_camps_of()',
      );

      return rows.map(r => ({ id: r.id, name: r.name, archivedAt: r.archived_at.toISOString(), role: r.role }));
    });
  }
}

/** Maps the errors the membership functions raise to the ones the service and the client understand. Anything else is rethrown. */
function mapCampFunctionError(error: unknown): unknown {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  const message = errorMessage(error);
  switch (code) {
    case '42501':
      return forbidden(message);
    case 'P0002':
      return new OrgNotFoundError();
    case '22023':
      return conflict(message);
    default:
      return error;
  }
}

/** True when the database refused the hold length range (the orgs_hold_minutes_check constraint). */
function isHoldMinutesViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23514' &&
    'constraint' in error &&
    error.constraint === 'orgs_hold_minutes_check'
  );
}
