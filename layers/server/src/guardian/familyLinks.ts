import type { Pool, PoolClient } from 'pg';
import { withOrg } from '@buxa/db';
import { familyGaps, isUuid, type Actor, type FamilyGap } from '@buxa/domain';
import { generateInviteToken, hashInviteToken } from '../invites/inviteToken';
import { recordAudit } from '../shared/audit/recordAudit';
import { assertAllowed } from '../shared/auth/authorize';
import { badRequest, conflict, notFound } from '../shared/http/errors';
import { guardedChildSql, guardianMarkSql } from './familyRuleSql';

/*
 * Staff side of the family sign-in link (guardian_link_invites). A link opens a household's children's records, so only admins
 * and owners may see, create or cancel one: the same people who decide who may collect a child. Row-level security says the
 * same. The raw token is returned once and only its hash is stored. Accepting is buxa_accept_guardian_link_v1.
 */

const assertMayManage = (actor: Actor): void => assertAllowed(actor, 'people:authorise_pickup', { orgId: actor.orgId });

/** Where one person stands: whether a login is linked, what stops a link, and the link still waiting to be used. */
export interface FamilyLinkState {
  linked: boolean;
  /** What the household lacks before a link can be made. */
  missing: FamilyGap[];
  pending: { id: string; expiresAt: string } | null;
}

/** The person's state, or null when there is no such person in the camp (or they are archived). */
async function readState(db: PoolClient, personId: string, lock: boolean): Promise<FamilyLinkState | null> {
  // The lock makes two creates for one person run one after the other, so only one link is ever waiting.
  const person = await db.query(
    `SELECT 1 FROM people WHERE id = $1 AND archived_at IS NULL${lock ? ' FOR UPDATE' : ''}`,
    [personId],
  );
  if (person.rowCount === 0) {
    return null;
  }
  const { rows } = await db.query<{ linked: boolean; guardian_mark: boolean; child: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM guardian_logins WHERE person_id = $1) AS linked,
            ${guardianMarkSql('$1')} AS guardian_mark,
            ${guardedChildSql('$1')} AS child`,
    [personId],
  );
  const pending = await db.query<{ id: string; expires_at: Date }>(
    `SELECT id, expires_at FROM guardian_link_invites
      WHERE person_id = $1 AND accepted_at IS NULL AND cancelled_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC LIMIT 1`,
    [personId],
  );
  const row = pending.rows[0];

  return {
    linked: rows[0].linked,
    missing: familyGaps({ signIn: true, guardianMark: rows[0].guardian_mark, child: rows[0].child }),
    pending: row ? { id: row.id, expiresAt: row.expires_at.toISOString() } : null,
  };
}

export async function familyLinkState(pool: Pool, actor: Actor, personId: string): Promise<FamilyLinkState | null> {
  assertMayManage(actor);
  if (!isUuid(personId)) {
    return null;
  }

  return withOrg(pool, actor.userId, actor.orgId, db => readState(db, personId, false));
}

/** Creates a link for one guardian and cancels any link still waiting for them. Lasts 7 days (the table's default). */
export async function createFamilyLink(
  pool: Pool,
  actor: Actor,
  personId: string,
): Promise<{ token: string; expiresAt: string }> {
  assertMayManage(actor);
  if (!isUuid(personId)) {
    throw notFound('Person not found');
  }
  const token = generateInviteToken();

  return withOrg(pool, actor.userId, actor.orgId, async db => {
    const state = await readState(db, personId, true);
    if (!state) {
      throw notFound('Person not found');
    }
    if (state.linked) {
      throw conflict('This person already has a family sign-in.');
    }
    if (state.missing.length > 0) {
      throw badRequest('A link needs a guardian with a child in their household.');
    }
    const email = await db.query('SELECT 1 FROM people WHERE id = $1 AND email IS NOT NULL', [personId]);
    if (email.rowCount === 0) {
      throw badRequest('Add an email address for this person first. The link only opens for that address.');
    }

    const replaced = await db.query<{ id: string }>(
      `UPDATE guardian_link_invites SET cancelled_at = now()
        WHERE person_id = $1 AND accepted_at IS NULL AND cancelled_at IS NULL RETURNING id`,
      [personId],
    );
    for (const old of replaced.rows) {
      await auditLink(db, actor, 'guardian.link_cancel', old.id, personId);
    }
    const { rows } = await db.query<{ id: string; expires_at: Date }>(
      `INSERT INTO guardian_link_invites (org_id, person_id, token_hash, created_by) VALUES ($1, $2, $3, $4)
       RETURNING id, expires_at`,
      [actor.orgId, personId, hashInviteToken(token), actor.userId],
    );
    await auditLink(db, actor, 'guardian.link_create', rows[0].id, personId);

    return { token, expiresAt: rows[0].expires_at.toISOString() };
  });
}

/** Removes a person's family sign-in at once. Admins and owners only; the database checks and audits it. */
export async function unlinkFamilyLogin(pool: Pool, actor: Actor, personId: string): Promise<void> {
  assertMayManage(actor);
  const gone = 'This person has no family sign-in.';
  if (!isUuid(personId)) {
    throw notFound(gone);
  }
  await withOrg(pool, actor.userId, actor.orgId, async db => {
    const { rows } = await db.query<{ removed: boolean }>('SELECT buxa_unlink_guardian_login_v1($1) AS removed', [
      personId,
    ]);
    if (!rows[0]?.removed) {
      throw notFound(gone);
    }
  });
}

/** Cancels a link that has not been used. Returns the person it was for. */
export async function cancelFamilyLink(pool: Pool, actor: Actor, inviteId: string): Promise<string> {
  assertMayManage(actor);
  const gone = 'This link cannot be cancelled. It may already have been used.';
  if (!isUuid(inviteId)) {
    throw notFound(gone);
  }

  return withOrg(pool, actor.userId, actor.orgId, async db => {
    const { rows } = await db.query<{ person_id: string }>(
      `UPDATE guardian_link_invites SET cancelled_at = now()
        WHERE id = $1 AND accepted_at IS NULL AND cancelled_at IS NULL RETURNING person_id`,
      [inviteId],
    );
    if (!rows[0]) {
      throw notFound(gone);
    }
    await auditLink(db, actor, 'guardian.link_cancel', inviteId, rows[0].person_id);

    return rows[0].person_id;
  });
}

const auditLink = (
  db: PoolClient,
  actor: Actor,
  action: 'guardian.link_create' | 'guardian.link_cancel',
  inviteId: string,
  personId: string,
): Promise<void> =>
  recordAudit(db, { actor, action, entity: 'guardian_link_invite', entityId: inviteId, data: { personId } });
