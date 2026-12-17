import type { Pool, PoolClient } from 'pg';
import { withOrg } from '@buxa/db';
import {
  can,
  createWaiverVersion,
  currentWaiverVersion,
  recordWaiverSignature,
  type Actor,
  type WaiverDraft,
  type WaiverSignature,
  type WaiverVersion,
} from '@buxa/domain';

/*
 * The waiver service (docs/phases/06-comms-extras.md, Decisions 3). Staff publish a new version; a guardian or adult signs the current
 * version for a camper they guard. Every write goes through withOrg, so row-level security applies, and the database refuses any edit
 * to a version or a signature (migration 0032). This is the service layer only: the parent portal screens are a later item.
 */

/** A staff action the actor's role does not allow. Maps to a 403 at the edge. */
export class WaiverForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WaiverForbiddenError';
  }
}

interface VersionRow {
  id: string;
  org_id: string;
  title: string;
  body: string;
  version: number;
  created_at: Date | string;
}

const COLUMNS = 'id, org_id, title, body, version, created_at, immutable';

const toVersion = (row: VersionRow): WaiverVersion => ({
  id: row.id,
  orgId: row.org_id,
  title: row.title,
  body: row.body,
  version: row.version,
  createdAt: new Date(row.created_at).toISOString(),
  immutable: true,
});

/** Every published version of the camp, oldest first. Only a camp member or a guardian of the camp can read them (RLS). */
async function allVersions(db: PoolClient, orgId: string): Promise<WaiverVersion[]> {
  const { rows } = await db.query<VersionRow>(
    `SELECT ${COLUMNS} FROM public.waiver_versions WHERE org_id = $1 ORDER BY version`,
    [orgId],
  );

  return rows.map(toVersion);
}

/**
 * Publishes a new waiver version for the camp. Only an actor the permissions allow (admin or owner) may publish. The version number is
 * one more than the highest already published, so an earlier version is never touched.
 */
export async function publishWaiverVersion(pool: Pool, actor: Actor, draft: WaiverDraft): Promise<WaiverVersion> {
  if (!can(actor, 'waivers:manage')) {
    throw new WaiverForbiddenError('Only an admin or owner can publish a waiver');
  }

  return withOrg(pool, actor.userId, actor.orgId, async db => {
    const previous = await allVersions(db, actor.orgId);
    const next = createWaiverVersion(previous, draft, actor.orgId);
    const { rows } = await db.query<VersionRow>(
      `INSERT INTO public.waiver_versions (org_id, title, body, version) VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
      [next.orgId, next.title, next.body, next.version],
    );

    return toVersion(rows[0]);
  });
}

/** The version a guardian would sign now, or null when the camp has published none. */
export async function currentWaiver(pool: Pool, userId: string, orgId: string): Promise<WaiverVersion | null> {
  return withOrg(pool, userId, orgId, async db => currentWaiverVersion(await allVersions(db, orgId)));
}

/**
 * Signs the current version for a camper. The signer must be the guardian linked to this login, and the camper a child that guardian
 * guards (or the signer's own person, for an adult). The database checks both and records the version, the time and the signer's name
 * (migration 0032, buxa_sign_waiver_v1). A later version does not change this signature.
 */
export async function signCurrentWaiver(
  pool: Pool,
  userId: string,
  orgId: string,
  camperPersonId: string,
): Promise<WaiverSignature> {
  return withOrg(pool, userId, orgId, async db => {
    const { rows } = await db.query<{
      signature_id: string;
      waiver_version_id: string;
      waiver_version: number;
      camper_person_id: string;
      signer_person_id: string;
      signer_name: string;
      signed_at: Date | string;
    }>('SELECT * FROM public.buxa_sign_waiver_v1($1)', [camperPersonId]);
    const row = rows[0];

    return recordWaiverSignature({
      version: { id: row.waiver_version_id, version: row.waiver_version },
      camperPersonId: row.camper_person_id,
      signerPersonId: row.signer_person_id,
      signerUserId: userId,
      signerName: row.signer_name ?? '',
      signedAt: new Date(row.signed_at).toISOString(),
    });
  });
}
