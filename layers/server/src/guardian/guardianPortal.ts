import type { Pool } from 'pg';
import { withOrg } from '@buxa/db';
import { credentialPayload } from '@buxa/domain';
import { hashInviteToken, looksLikeInviteToken } from '../invites/inviteToken';
import { badgeContext, type BadgeCipher, type SealedToken } from '../credentials/badgeCipher';

/*
 * The parent portal's data access (docs/specs/parent-portal.md). Every read runs through withOrg as the parent's
 * login, so row-level security decides which children a parent sees. These functions add no access rule of their own: a parent
 * who is not a guardian gets empty results.
 */

/*
 * Every read of a child names guardian_can_see_person itself. Row-level security alone is not enough: a parent who also works at the
 * camp passes the staff policies, which show every person in it.
 */

interface GuardedCamp {
  orgId: string;
  name: string;
  /** The camp's own time zone (an IANA name). Session times are shown in it, the same as the camp's staff see them. */
  timezone: string;
}

export interface GuardedChild {
  id: string;
  givenName: string;
  familyName: string;
  dateOfBirth: string;
}

export interface ChildDetail extends GuardedChild {
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyContactRelationship: string | null;
  classes: { name: string; location: string }[];
}

export interface ChildMembership {
  plan: string;
  startsOn: string;
  endsOn: string;
  revokedAt: string | null;
}

interface ChildRegistration {
  registrationId: string;
  status: string;
  submittedAt: string;
  files: { name: string; contentType: string; reviewStatus: string }[];
}

/** A check-in as a guardian sees it: the day and time only. The method, the place and the device are never sent. */
export interface ChildCheckIn {
  checkedInAt: string;
  checkedOutAt: string | null;
}

/** The contact details a guardian may change for themself. */
interface OwnContactInput {
  phone: string;
  email: string | null;
}

/** One session a child is enrolled in: the class it is part of, and when and where it meets. */
export interface ChildSession {
  sessionName: string | null;
  className: string;
  location: string;
  startsAt: string;
  endsAt: string;
}

const iso = (value: Date | string | null): string | null => (value === null ? null : new Date(value).toISOString());

/** The camps where this login guards at least one child. Empty for a login with no guardian link. */
export async function guardedCamps(pool: Pool, userId: string): Promise<GuardedCamp[]> {
  return withOrg(pool, userId, null, async db => {
    const { rows } = await db.query<{ org_id: string; org_name: string; org_timezone: string }>(
      'SELECT org_id, org_name, org_timezone FROM buxa_guardian_camps_v2()',
    );

    return rows.map(row => ({ orgId: row.org_id, name: row.org_name, timezone: row.org_timezone }));
  });
}

/** What a signed-in visitor is asked to confirm, or null when the link cannot be used. Reads only. */
export async function previewGuardianLink(
  pool: Pool,
  userId: string,
  token: string,
): Promise<{ campName: string; emailMatches: boolean } | null> {
  if (!looksLikeInviteToken(token)) {
    return null;
  }

  return withOrg(pool, userId, null, async db => {
    const { rows } = await db.query<{ camp_name: string; email_matches: boolean }>(
      'SELECT camp_name, email_matches FROM buxa_preview_guardian_link_v1($1)',
      [hashInviteToken(token)],
    );

    return rows[0] ? { campName: rows[0].camp_name, emailMatches: rows[0].email_matches } : null;
  });
}

/**
 * Accepts a one-time link. Returns the camp and the guardian's person id, or null for a malformed token. A link that is used,
 * expired, cancelled or unknown throws the database's message, which the page shows as "no longer valid".
 */
export async function acceptGuardianLink(
  pool: Pool,
  userId: string,
  token: string,
): Promise<{ campId: string; guardianPersonId: string } | null> {
  if (!looksLikeInviteToken(token)) {
    return null;
  }

  return withOrg(pool, userId, null, async db => {
    const { rows } = await db.query<{ camp_id: string; guardian_person_id: string }>(
      'SELECT camp_id, guardian_person_id FROM buxa_accept_guardian_link_v1($1)',
      [hashInviteToken(token)],
    );

    return rows[0] ? { campId: rows[0].camp_id, guardianPersonId: rows[0].guardian_person_id } : null;
  });
}

/** The children the login guards in one camp. Row-level security returns only the children of the guardian's households. */
export async function guardedChildren(pool: Pool, userId: string, campId: string): Promise<GuardedChild[]> {
  return withOrg(pool, userId, campId, async db => {
    const { rows } = await db.query<{ id: string; given_name: string; family_name: string; date_of_birth: string }>(
      `SELECT id, given_name, family_name, date_of_birth::text AS date_of_birth
         FROM people WHERE archived_at IS NULL AND guardian_can_see_person(id) ORDER BY family_name, given_name`,
    );

    return rows.map(row => ({
      id: row.id,
      givenName: row.given_name,
      familyName: row.family_name,
      dateOfBirth: row.date_of_birth,
    }));
  });
}

/** Child details: name, birth date, emergency contact, and the classes the child is enrolled in. Medical details are not stored here yet. */
export async function childDetail(
  pool: Pool,
  userId: string,
  campId: string,
  childId: string,
): Promise<ChildDetail | null> {
  return withOrg(pool, userId, campId, async db => {
    const person = await db.query<{
      id: string;
      given_name: string;
      family_name: string;
      date_of_birth: string;
      emergency_contact_name: string | null;
      emergency_contact_phone: string | null;
      emergency_contact_relationship: string | null;
    }>(
      `SELECT id, given_name, family_name, date_of_birth::text AS date_of_birth,
              emergency_contact_name, emergency_contact_phone, emergency_contact_relationship
         FROM people WHERE id = $1 AND archived_at IS NULL AND guardian_can_see_person(id)`,
      [childId],
    );
    const row = person.rows[0];
    if (!row) {
      return null;
    }
    const classes = await db.query<{ name: string; location: string }>(
      `SELECT c.name, c.location FROM enrolments e JOIN classes c ON c.id = e.class_id AND c.org_id = e.org_id
        WHERE e.person_id = $1 AND e.status = 'enrolled' ORDER BY c.name`,
      [childId],
    );

    return {
      id: row.id,
      givenName: row.given_name,
      familyName: row.family_name,
      dateOfBirth: row.date_of_birth,
      emergencyContactName: row.emergency_contact_name,
      emergencyContactPhone: row.emergency_contact_phone,
      emergencyContactRelationship: row.emergency_contact_relationship,
      classes: classes.rows.map(c => ({ name: c.name, location: c.location })),
    };
  });
}

export async function childMemberships(
  pool: Pool,
  userId: string,
  campId: string,
  childId: string,
): Promise<ChildMembership[]> {
  return withOrg(pool, userId, campId, async db => {
    const { rows } = await db.query<{ plan: string; starts_on: string; ends_on: string; revoked_at: Date | null }>(
      `SELECT plan, starts_on::text AS starts_on, ends_on::text AS ends_on, revoked_at
         FROM memberships WHERE person_id = $1 AND guardian_can_see_person($1) ORDER BY starts_on DESC`,
      [childId],
    );

    return rows.map(r => ({ plan: r.plan, startsOn: r.starts_on, endsOn: r.ends_on, revokedAt: iso(r.revoked_at) }));
  });
}

/** Registrations that name this child, with the status and file names only. File bytes are never selected here. */
export async function childRegistrations(
  pool: Pool,
  userId: string,
  campId: string,
  childId: string,
): Promise<ChildRegistration[]> {
  return withOrg(pool, userId, campId, async db => {
    const regs = await db.query<{ id: string; status: string; created_at: Date }>(
      `SELECT DISTINCT r.id, r.status, r.created_at
         FROM registrations r JOIN registration_classes rc ON rc.registration_id = r.id AND rc.org_id = r.org_id
        WHERE rc.person_id = $1 AND guardian_can_see_person($1) ORDER BY r.created_at DESC`,
      [childId],
    );
    const out: ChildRegistration[] = [];
    for (const reg of regs.rows) {
      const files = await db.query<{ name: string; content_type: string; review_status: string }>(
        `SELECT name, content_type, review_status FROM registration_files WHERE registration_id = $1 ORDER BY uploaded_at`,
        [reg.id],
      );
      out.push({
        registrationId: reg.id,
        status: reg.status,
        submittedAt: iso(reg.created_at) ?? '',
        files: files.rows.map(f => ({ name: f.name, contentType: f.content_type, reviewStatus: f.review_status })),
      });
    }

    return out;
  });
}

/**
 * The badge QR payload for one child. The database returns the sealed token only for a child this login guards; this function
 * opens it with the server key and returns the payload the QR encodes. The token is not returned anywhere else.
 */
export async function childBadgePayload(
  pool: Pool,
  cipher: BadgeCipher,
  userId: string,
  campId: string,
  childId: string,
): Promise<string | null> {
  const sealed: SealedToken | null = await withOrg(pool, userId, campId, async db => {
    const { rows } = await db.query<{
      sealed_ciphertext: Buffer;
      sealed_iv: Buffer;
      sealed_auth_tag: Buffer;
    }>('SELECT sealed_ciphertext, sealed_iv, sealed_auth_tag FROM buxa_guardian_badge_v1($1)', [childId]);
    const row = rows[0];

    return row ? { ciphertext: row.sealed_ciphertext, iv: row.sealed_iv, authTag: row.sealed_auth_tag } : null;
  });
  if (!sealed) {
    return null;
  }
  const token = cipher.open(sealed, badgeContext(campId, childId));

  return credentialPayload(token);
}

export async function childCheckIns(
  pool: Pool,
  userId: string,
  campId: string,
  childId: string,
): Promise<ChildCheckIn[]> {
  return withOrg(pool, userId, campId, async db => {
    const { rows } = await db.query<{ checked_in_at: Date; checked_out_at: Date | null }>(
      `SELECT checked_in_at, checked_out_at FROM check_ins WHERE person_id = $1 AND guardian_can_see_person($1)
        ORDER BY checked_in_at DESC LIMIT 100`,
      [childId],
    );

    return rows.map(r => ({
      checkedInAt: iso(r.checked_in_at) ?? '',
      checkedOutAt: iso(r.checked_out_at),
    }));
  });
}

/**
 * The class days a child is scheduled in (class_day_participants), soonest first: the class each belongs to and when and where it
 * meets. A place that is no longer enrolled is left out. Row-level security (class_day_participants_guardian_read,
 * enrolments_guardian_read) limits the rows to the guardian's own households.
 */
export async function childSchedule(
  pool: Pool,
  userId: string,
  campId: string,
  childId: string,
): Promise<ChildSession[]> {
  return withOrg(pool, userId, campId, async db => {
    const { rows } = await db.query<{
      session_name: string | null;
      class_name: string;
      location: string;
      starts_at: Date;
      ends_at: Date;
    }>(
      `SELECT se.name AS session_name, c.name AS class_name, m.location, m.starts_at, m.ends_at
         FROM class_day_participants mp
         JOIN enrolments e ON e.id = mp.enrolment_id AND e.org_id = mp.org_id
         JOIN class_days m ON m.id = mp.class_day_id AND m.org_id = mp.org_id
         JOIN classes c ON c.id = m.class_id AND c.org_id = e.org_id
         JOIN sessions se ON se.id = c.session_id AND se.org_id = e.org_id
        WHERE mp.person_id = $1 AND guardian_can_see_person($1) AND e.status = 'enrolled' AND e.cancelled_at IS NULL
          AND m.cancelled_at IS NULL AND m.status <> 'cancelled'
        ORDER BY m.starts_at
        LIMIT 1000`,
      [childId],
    );

    return rows.map(r => ({
      sessionName: r.session_name,
      className: r.class_name,
      location: r.location,
      startsAt: iso(r.starts_at) ?? '',
      endsAt: iso(r.ends_at) ?? '',
    }));
  });
}

/**
 * The signed-in guardian's own saved phone and email in one camp, to fill the contact form. Like the write below, the database
 * (buxa_guardian_own_contact_v1) finds the person from the login and the camp. Null for a login with no guardian link.
 */
export async function ownContact(
  pool: Pool,
  userId: string,
  campId: string,
): Promise<{ phone: string | null; email: string | null } | null> {
  return withOrg(pool, userId, campId, async db => {
    const { rows } = await db.query<{ phone: string | null; email: string | null }>(
      'SELECT phone, email FROM buxa_guardian_own_contact_v1()',
    );

    return rows[0] ?? null;
  });
}

/**
 * Updates the signed-in guardian's own phone and email in one camp. The database (buxa_guardian_update_own_contact_v1)
 * finds the guardian's own person from the login and the camp, and checks the guardian link before it writes. No person id is passed in,
 * so a guardian cannot change anyone else's details. A login with no guardian link is refused by the database. False when the new
 * email is not the address this login signed in with: an address is only changed to one that is confirmed.
 */
export async function updateOwnContact(
  pool: Pool,
  userId: string,
  campId: string,
  input: OwnContactInput,
): Promise<boolean> {
  try {
    await withOrg(pool, userId, campId, db =>
      db.query('SELECT buxa_guardian_update_own_contact_v1($1, $2)', [input.phone, input.email]),
    );
  } catch (error) {
    if ((error as { constraint?: unknown }).constraint === 'guardian_email_unverified') {
      return false;
    }
    throw error;
  }

  return true;
}
