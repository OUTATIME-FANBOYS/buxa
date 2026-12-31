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
 * to a version or a signature. This is the service layer only: the parent portal screens are a later item.
 */

/** The waiver on screen is no longer the current one. */
export class WaiverChangedError extends Error {
  constructor() {
    super('The waiver changed. Read the new version, then sign it.');
    this.name = 'WaiverChangedError';
  }
}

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
 * (buxa_sign_waiver_v1). A later version does not change this signature. With `expectedVersionId` (the version the signer was
 * shown), nothing is signed if a newer version was published meanwhile.
 */
export async function signCurrentWaiver(
  pool: Pool,
  userId: string,
  orgId: string,
  camperPersonId: string,
  expectedVersionId?: string,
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
    // Thrown inside the transaction, so the signature just written is rolled back.
    if (expectedVersionId !== undefined && row.waiver_version_id !== expectedVersionId) {
      throw new WaiverChangedError();
    }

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

/** What a family sees for one child: the version to sign now, and the latest one signed for this child. */
export interface ChildWaiver {
  current: WaiverVersion | null;
  signed: { version: WaiverVersion; signerName: string; signedAt: string } | null;
}

export async function childWaiver(
  pool: Pool,
  userId: string,
  orgId: string,
  camperPersonId: string,
): Promise<ChildWaiver> {
  return withOrg(pool, userId, orgId, async db => {
    const versions = await allVersions(db, orgId);
    const { rows } = await db.query<{ waiver_version_id: string; signer_name: string; signed_at: Date | string }>(
      `SELECT s.waiver_version_id, s.signer_name, s.signed_at
         FROM public.waiver_signatures s
         JOIN public.waiver_versions v ON v.org_id = s.org_id AND v.id = s.waiver_version_id
        WHERE s.org_id = $1 AND s.camper_person_id = $2
        ORDER BY v.version DESC, s.signed_at
        LIMIT 1`,
      [orgId, camperPersonId],
    );
    const version = versions.find(v => v.id === rows[0]?.waiver_version_id);

    return {
      current: currentWaiverVersion(versions),
      signed: version
        ? { version, signerName: rows[0].signer_name, signedAt: new Date(rows[0].signed_at).toISOString() }
        : null,
    };
  });
}

/** The most names or signatures a staff page lists; the counts are always of everything. */
const LIST_LIMIT = 100;

const UNSIGNED = `FROM public.people p
  JOIN public.person_roles r ON r.org_id = p.org_id AND r.person_id = p.id AND r.role = 'camper'
 WHERE p.org_id = $1 AND p.archived_at IS NULL
   AND NOT EXISTS (SELECT 1 FROM public.waiver_signatures s
                    WHERE s.org_id = p.org_id AND s.camper_person_id = p.id AND s.waiver_version_id = $2)`;

export interface WaiverOverview {
  /** Newest first. */
  versions: (WaiverVersion & {
    signatureCount: number;
    signatures: { camperName: string; signerName: string; signedAt: string }[];
  })[];
  /** Campers who have not signed the newest version. */
  unsigned: { count: number; names: string[] };
}

/** Every version with who signed it, and who has still to sign. For those who may publish. */
export async function waiverOverview(pool: Pool, actor: Actor): Promise<WaiverOverview> {
  if (!can(actor, 'waivers:manage')) {
    throw new WaiverForbiddenError('Only an admin or owner can see waiver signatures');
  }

  return withOrg(pool, actor.userId, actor.orgId, async db => {
    const versions = (await allVersions(db, actor.orgId)).reverse();
    const signed = [];
    for (const version of versions) {
      const { rows } = await db.query<{ camper: string; signer_name: string; signed_at: Date; total: string }>(
        `SELECT c.given_name || ' ' || c.family_name AS camper, s.signer_name, s.signed_at, count(*) OVER () AS total
           FROM public.waiver_signatures s
           JOIN public.people c ON c.org_id = s.org_id AND c.id = s.camper_person_id
          WHERE s.org_id = $1 AND s.waiver_version_id = $2
          ORDER BY s.signed_at DESC
          LIMIT ${LIST_LIMIT}`,
        [actor.orgId, version.id],
      );
      signed.push({
        ...version,
        signatureCount: Number(rows[0]?.total ?? 0),
        signatures: rows.map(r => ({
          camperName: r.camper,
          signerName: r.signer_name,
          signedAt: new Date(r.signed_at).toISOString(),
        })),
      });
    }
    const current = versions[0];
    if (!current) {
      return { versions: signed, unsigned: { count: 0, names: [] } };
    }
    const { rows } = await db.query<{ name: string; total: string }>(
      `SELECT p.given_name || ' ' || p.family_name AS name, count(*) OVER () AS total ${UNSIGNED}
        ORDER BY p.family_name, p.given_name LIMIT ${LIST_LIMIT}`,
      [actor.orgId, current.id],
    );

    return {
      versions: signed,
      unsigned: { count: Number(rows[0]?.total ?? 0), names: rows.map(r => r.name) },
    };
  });
}

/**
 * Which of these people are campers who have not signed the newest waiver. Empty when the camp has none. Only owners, admins and
 * staff can read signatures, so anyone else gets an empty set rather than everyone marked unsigned.
 */
export async function unsignedCampers(pool: Pool, actor: Actor, personIds: readonly string[]): Promise<Set<string>> {
  if (actor.role === 'viewer' || personIds.length === 0) {
    return new Set();
  }

  return withOrg(pool, actor.userId, actor.orgId, async db => {
    const current = currentWaiverVersion(await allVersions(db, actor.orgId));
    if (!current) {
      return new Set<string>();
    }
    const { rows } = await db.query<{ id: string }>(`SELECT p.id ${UNSIGNED} AND p.id = ANY($3::uuid[])`, [
      actor.orgId,
      current.id,
      personIds,
    ]);

    return new Set(rows.map(r => r.id));
  });
}
