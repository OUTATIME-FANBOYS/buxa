import { decideOneClassPerSession, decideSessionPurchase, type Actor } from '@buxa/domain';
import type { RegistrationStatus } from '@buxa/domain';
import { recordAudit } from '../shared/audit/recordAudit';
import type { Db } from '../people/pgRows';
import { placementFactsInTx, settleClassesInTx, takeClassPlaceInTx } from './PgRegistrationPlaces';
import { randomUUID } from 'node:crypto';
import type { DataCipher } from '../shared/crypto/envelope';
import { openAnswers, sealAnswers, type StoredAnswerColumns } from './sealedAnswers';
import { insertDocumentsInTx } from './PgRegistrationFiles';
import {
  RegistrationFormNoSessionsError,
  RegistrationFormNotFoundError,
  RegistrationNotFoundError,
  RegistrationSessionNotFoundError,
  RegistrationRefusedError,
} from './errors';
import type {
  ConfirmationRule,
  FormDeletionRule,
  NewPurchase,
  NewRegistration,
  PlacementRule,
  RegistrationFactsInTx,
  RegistrationFormWrite,
  RegistrationRule,
  SubmittedRegistration,
} from './RegistrationRepository';

/*
 * Writes for registration forms and submissions. Each write audits itself in the same transaction (the caller runs it inside withOrg).
 * Postgres errors are translated here, into the domain errors in ./errors.ts, before they leave this file.
 */

/** The session set is replaced by a function: the request role has no DELETE on it. */
async function replaceSessions(db: Db, actor: Actor, formId: string, sessionIds: string[]): Promise<void> {
  try {
    await db.query('SELECT buxa_replace_form_sessions_v2($1, $2, $3::uuid[])', [actor.orgId, formId, sessionIds]);
  } catch (error) {
    throw translateSessionError(error);
  }
}

function translateSessionError(error: unknown): unknown {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  const message = error instanceof Error ? error.message : '';
  if (code === 'P0002' && message === 'Session not found') {
    return new RegistrationSessionNotFoundError();
  }
  if (code === 'P0002') {
    return new RegistrationFormNotFoundError();
  }

  return error;
}

/**
 * Every session id must be a session of this camp. Drafts name sessions without a foreign key (a uuid array), so the check is here,
 * inside the transaction; the publish copy checks again when it writes the live rows.
 */
async function requireSessionsInCamp(db: Db, sessionIds: readonly string[]): Promise<void> {
  const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM sessions WHERE id = ANY($1::uuid[])', [
    [...sessionIds],
  ]);
  if (rows[0].n !== new Set(sessionIds).size) {
    throw new RegistrationSessionNotFoundError();
  }
}

/**
 * Creates a form. Its draft holds the values; nothing is published yet, so the live name and season are the same as the draft, and no live session rows are written. Families cannot see a form until it is published.
 */
export async function insertForm(db: Db, actor: Actor, input: RegistrationFormWrite): Promise<string> {
  await requireSessionsInCamp(db, input.sessionIds);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO registration_forms (org_id, name, season, draft_name, draft_season, draft_session_ids, draft_fields)
     VALUES ($1, $2, $3, $2, $3, $4::uuid[], $5::jsonb) RETURNING id`,
    [actor.orgId, input.name, input.season, input.sessionIds, JSON.stringify(input.fields)],
  );
  const id = rows[0].id;
  await recordAudit(db, {
    actor,
    action: 'registration_form.create',
    entity: 'registration_form',
    entityId: id,
    data: { name: input.name },
  });

  return id;
}

/**
 * Saves the draft: name, season, sessions and questions. The live name, season and sessions, and the published version, are not
 * touched; only a publish changes them (families register on the published version). Audited with the name only.
 */
export async function updateFormRow(db: Db, actor: Actor, formId: string, input: RegistrationFormWrite): Promise<void> {
  await requireSessionsInCamp(db, input.sessionIds);
  const { rowCount } = await db.query(
    `UPDATE registration_forms
        SET draft_name = $2, draft_season = $3, draft_session_ids = $4::uuid[], draft_fields = $5::jsonb, updated_at = now()
      WHERE id = $1`,
    [formId, input.name, input.season, input.sessionIds, JSON.stringify(input.fields)],
  );
  if (rowCount === 0) {
    throw new RegistrationFormNotFoundError();
  }
  await recordAudit(db, {
    actor,
    action: 'registration_form.update',
    entity: 'registration_form',
    entityId: formId,
    data: { name: input.name },
  });
}

/**
 * Publishes the draft in one transaction: the draft's name, season and sessions become the live row (the session set is replaced,
 * and every session must still be in this camp), and the draft's questions, name, season and session ids are written as the next
 * immutable version. A form whose draft has no sessions is refused, and nothing is written.
 */
export async function publishFormRow(db: Db, actor: Actor, formId: string): Promise<number> {
  const { rows } = await db.query<{
    name: string;
    season: string | null;
    session_ids: string[];
    fields: unknown;
    version: number;
  }>(
    `SELECT f.draft_name AS name, f.draft_season AS season, f.draft_session_ids::text[] AS session_ids, f.draft_fields AS fields,
            COALESCE((SELECT max(v.version) FROM registration_form_versions v WHERE v.form_id = f.id), 0) + 1 AS version
       FROM registration_forms f WHERE f.id = $1 FOR UPDATE`,
    [formId],
  );
  const draft = rows[0];
  if (!draft) {
    throw new RegistrationFormNotFoundError();
  }
  if (draft.session_ids.length === 0) {
    throw new RegistrationFormNoSessionsError();
  }
  // Replaces the live session set. The function refuses a session that is not in this camp (P0002), so nothing below runs for it.
  await replaceSessions(db, actor, formId, draft.session_ids);
  await db.query(
    `INSERT INTO registration_form_versions (org_id, form_id, version, fields, published_by, name, season, session_ids)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8::uuid[])`,
    [
      actor.orgId,
      formId,
      draft.version,
      JSON.stringify(draft.fields),
      actor.userId,
      draft.name,
      draft.season,
      draft.session_ids,
    ],
  );
  await db.query(
    `UPDATE registration_forms
        SET name = draft_name, season = draft_season, published_version = $2, updated_at = now()
      WHERE id = $1`,
    [formId, draft.version],
  );
  await recordAudit(db, {
    actor,
    action: 'registration_form.publish',
    entity: 'registration_form',
    entityId: formId,
    data: { version: draft.version },
  });

  return draft.version;
}

/**
 * Deletes a form that no registration names. The count and the row lock are taken in this transaction, so a registration cannot be
 * added between the check and the delete. The database function refuses the same case as a backstop; its refusal
 * is translated here, so the caller sees the same error either way.
 */
export async function deleteFormInTx(db: Db, actor: Actor, formId: string, rule: FormDeletionRule): Promise<void> {
  const { rows } = await db.query<{ name: string; registration_count: number }>(
    `SELECT f.name, (SELECT count(*)::int FROM registrations r WHERE r.form_id = f.id) AS registration_count
       FROM registration_forms f WHERE f.id = $1 FOR UPDATE`,
    [formId],
  );
  const form = rows[0];
  if (!form) {
    throw new RegistrationFormNotFoundError();
  }
  const decision = rule({ registrationCount: form.registration_count });
  if (!decision.allow) {
    throw new RegistrationRefusedError(decision.reason);
  }
  try {
    await db.query('SELECT buxa_delete_registration_form_v1($1, $2)', [actor.orgId, formId]);
  } catch (error) {
    throw translateFormDeleteError(error);
  }
  await recordAudit(db, {
    actor,
    action: 'registration_form.delete',
    entity: 'registration_form',
    entityId: formId,
    data: { name: form.name },
  });
}

function translateFormDeleteError(error: unknown): unknown {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  const constraint =
    typeof error === 'object' && error !== null && 'constraint' in error ? error.constraint : undefined;
  if (constraint === 'registration_form_has_registrations') {
    return new RegistrationRefusedError('form_has_registrations');
  }
  if (code === 'P0002') {
    return new RegistrationFormNotFoundError();
  }

  return error;
}

/**
 * Locks the form, gathers the facts the rule needs, and writes the registration only when the rule allows it. The lock serialises
 * submissions to one form. Then, in one transaction: the purchases (one per child per session), the classes the children are placed in
 * (the placement rule reads the seats under the row locks, so two families racing for the last place cannot both take it), and each
 * place is written through the same enrolment path as a staff enrolment.
 */
export async function insertRegistrationInTx(
  db: Db,
  cipher: DataCipher,
  actor: Actor,
  registration: NewRegistration,
  rule: RegistrationRule,
  place: PlacementRule,
): Promise<SubmittedRegistration> {
  // The sessions a family may ask for are the published version's, never the draft's.
  const { rows } = await db.query<{ published_version: number | null; session_ids: string[] }>(
    `SELECT f.published_version, buxa_form_published_session_ids(f.org_id, f.id)::text[] AS session_ids
       FROM registration_forms f WHERE f.id = $1 FOR UPDATE OF f`,
    [registration.formId],
  );
  if (rows.length === 0) {
    throw new RegistrationFormNotFoundError();
  }
  // A session takes registrations only while it is live. A draft or archived session of the form is closed: a
  // submission that names it is refused. A session that is archived by archived_at alone (an older release) is closed too.
  const sessions = await db.query<{ id: string; closed: boolean }>(
    `SELECT c.id, (c.status <> 'live' OR c.archived_at IS NOT NULL) AS closed
       FROM sessions c
      WHERE c.org_id = $1 AND c.id = ANY($2::uuid[])`,
    [actor.orgId, rows[0].session_ids],
  );
  const facts: RegistrationFactsInTx = {
    publishedVersion: rows[0].published_version,
    formSessionIds: rows[0].session_ids,
    closedSessionIds: sessions.rows.filter(r => r.closed).map(r => r.id),
  };
  const decision = rule(facts);
  if (!decision.allow) {
    throw new RegistrationRefusedError(decision.reason);
  }

  // The id is chosen here because the sealed answers are bound to it.
  const id = randomUUID();
  const answers = sealAnswers(cipher, actor.orgId, id, registration.answers);
  await db.query(
    `INSERT INTO registrations (id, org_id, form_id, form_version, answers, answers_sealed, submitted_by)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
    [id, actor.orgId, registration.formId, registration.version, answers.plain, answers.sealed, actor.userId],
  );
  // registration_sessions is no longer written: a registration's sessions are derived from its places (registration_classes).
  for (const purchase of registration.purchases) {
    await recordPurchaseInTx(db, actor, id, purchase);
  }
  // The placement is decided under the locks, so the seats the rule sees are the ones each place is written against.
  const stock = await placementFactsInTx(
    db,
    actor,
    [...new Set(registration.picks.map(p => p.sessionId))],
    registration.children.map(c => c.camperId),
  );
  const planned = place({
    sessions: stock.sessions,
    children: registration.children.map(c => ({
      camperId: c.camperId,
      dateOfBirth: c.dateOfBirth,
      busy: stock.busy[c.camperId] ?? [],
    })),
  });
  // The service refuses a plan with any refusal before this point; a refusal here is a backstop, and writes nothing.
  const placed = planned.flatMap(p => (p.outcome.kind === 'refuse' ? [] : [{ ...p, classId: p.outcome.classId }]));
  if (placed.length !== planned.length) {
    throw new RegistrationRefusedError('class_refused');
  }
  // One class per child per session, checked on the plan under the same transaction as the places it guards.
  const oneClass = decideOneClassPerSession(
    placed.map(p => ({ camperId: p.camperId, sessionId: p.sessionId, classId: p.classId })),
  );
  if (!oneClass.allow) {
    throw new RegistrationRefusedError(oneClass.reason);
  }
  for (const placement of placed) {
    await takeClassPlaceInTx(db, actor, id, { camperId: placement.camperId, classId: placement.classId });
  }
  await insertDocumentsInTx(db, actor, cipher, id, registration.documents);
  await recordAudit(db, {
    actor,
    action: 'registration.submit',
    entity: 'registration',
    entityId: id,
    data: {
      formId: registration.formId,
      sessions: registration.sessionIds.length,
      places: planned.length,
      documents: registration.documents.length,
    },
  });

  return { id, placements: planned };
}

/**
 * Records a child's purchase of a session for a registration (issue #459). Refused, with nothing written, when the child already has
 * a live purchase of that session. A purchase that loses a race to another one is refused by the unique index the same way.
 */
async function recordPurchaseInTx(db: Db, actor: Actor, registrationId: string, purchase: NewPurchase): Promise<void> {
  const { rows } = await db.query<{ taken: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM session_purchases
                     WHERE session_id = $1 AND person_id = $2 AND cancelled_at IS NULL) AS taken`,
    [purchase.sessionId, purchase.camperId],
  );
  const decision = decideSessionPurchase({ alreadyPurchased: rows[0]?.taken ?? false });
  if (!decision.allow) {
    throw new RegistrationRefusedError(decision.reason);
  }
  try {
    await db.query(
      `INSERT INTO session_purchases (org_id, session_id, person_id, registration_id, price_minor, price_currency,
                                      list_price_minor, discount_applied)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        actor.orgId,
        purchase.sessionId,
        purchase.camperId,
        registrationId,
        purchase.price?.priceMinor ?? null,
        purchase.price?.priceCurrency ?? null,
        purchase.price?.listPriceMinor ?? null,
        purchase.price?.discountApplied ?? false,
      ],
    );
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      throw new RegistrationRefusedError('already_purchased');
    }
    throw error;
  }
  // The purchase makes the session membership, in the same transaction: enrolment (and a waitlist place) needs it. The membership runs
  // for the session's own dates and is named after the session.
  await db.query(
    `INSERT INTO memberships (org_id, person_id, session_id, plan, starts_on, ends_on)
     SELECT p.org_id, $2, p.id, LEFT(COALESCE(NULLIF(btrim(p.name), ''), 'Session'), 80), p.starts_on, p.ends_on
       FROM sessions p
      WHERE p.id = $1 AND p.org_id = $3`,
    [purchase.sessionId, purchase.camperId, actor.orgId],
  );
}

/**
 * Locks the registration, checks its status against the rule and, on allow, confirms it. The audit row is written in the same
 * transaction, so a confirmation without its entry cannot exist.
 */
export async function confirmRegistrationInTx(
  db: Db,
  actor: Actor,
  registrationId: string,
  rule: ConfirmationRule,
): Promise<void> {
  const { rows } = await db.query<{ status: RegistrationStatus; form_id: string }>(
    'SELECT status, form_id FROM registrations WHERE id = $1 FOR UPDATE',
    [registrationId],
  );
  const registration = rows[0];
  if (!registration) {
    throw new RegistrationNotFoundError();
  }
  const decision = rule(registration.status);
  if (!decision.allow) {
    throw new RegistrationRefusedError(decision.reason);
  }
  await db.query(
    `UPDATE registrations SET status = 'confirmed', confirmed_at = now(), confirmed_by = $2 WHERE id = $1`,
    [registrationId, actor.userId],
  );
  await settleClassesInTx(db, actor, registrationId);
  await recordAudit(db, {
    actor,
    action: 'registration.confirm',
    entity: 'registration',
    entityId: registrationId,
    data: { formId: registration.form_id },
  });
}

/**
 * The people a registration names as campers: the children chosen for its classes, and any active camper whose name and birth date
 * match the camper answers (registrations recorded before classes were chosen have no places). Runs inside the confirmation
 * transaction, so the badges it leads to commit with the confirmation.
 */
export async function camperIdsInTx(db: Db, cipher: DataCipher, registrationId: string): Promise<string[]> {
  const stored = await db.query<StoredAnswerColumns>(
    'SELECT id, org_id, answers, answers_sealed FROM registrations WHERE id = $1',
    [registrationId],
  );
  const answers = stored.rows[0]
    ? (openAnswers(cipher, stored.rows[0]) as { standard?: Record<string, string> })
    : undefined;
  const { camperFirstName, camperLastName, camperBirthDate } = answers?.standard ?? {};
  // An answer that is missing is null, which matches nobody.
  const { rows } = await db.query<{ id: string }>(
    `SELECT rc.person_id AS id FROM registration_classes rc WHERE rc.registration_id = $1
     UNION
     SELECT DISTINCT p.id
       FROM registrations r
       JOIN people p ON p.org_id = r.org_id
        AND lower(btrim(p.given_name)) = lower(btrim($2::text))
        AND lower(btrim(p.family_name)) = lower(btrim($3::text))
        AND to_char(p.date_of_birth, 'YYYY-MM-DD') = $4::text
        AND p.archived_at IS NULL
       JOIN person_roles pr ON pr.org_id = p.org_id AND pr.person_id = p.id AND pr.role = 'camper'
      WHERE r.id = $1`,
    [registrationId, camperFirstName ?? null, camperLastName ?? null, camperBirthDate ?? null],
  );

  return rows.map(r => r.id);
}
