import {
  MAX_AGE_LIMIT,
  classDatesRefusal,
  decideEnrolment,
  describeRefusal,
  holdExpiresAt,
  isUuid,
  toLocalDate,
  type Actor,
  type Span,
} from '@buxa/domain';
import { recordAudit } from '../shared/audit/recordAudit';
import type { Db } from '../people/pgRows';
import { activeFactsFor } from '../classes/PgClassQueries';
import { isClassError, isEnrolmentRefusal } from '../classes/errors';
import { countTaken, enrolInTransaction, insertEnrolment, lockCamper, lockClass } from '../classes/PgEnrolmentWrites';
import { placeHoldInTransaction, releaseExpiredHoldsInSession } from '../holds/PgSeatHoldWrites';
import { RegistrationClassNotFoundError, RegistrationRefusedError } from './errors';
import type { ClassLookup, PlacementStock } from './RegistrationRepository';
import { placementSessions } from './placementSessions';

/*
 * The child-and-class places of a registration. The family chooses the session and the children; the class is placed by the rule in
 * libs/domain (registration/placement) under the same locks. Each place is taken under the same locks
 * as an enrolment (the camper's row, then the class's row, see PgEnrolmentWrites), with the same rule (decideEnrolment). A place that
 * is free at submission is held for the child, recorded with the household they belong to (seat_holds, 15 minutes). Siblings each hold their own place in the same class. A full class puts the child on its waitlist: a waitlist
 * enrolment, in the order they joined. Confirmation releases each hold as 'completed' and creates the enrolment.
 * Everything here runs inside the caller's transaction (withOrg), so a refused place leaves nothing behind.
 */

/** One child's place to take: the class the placement chose for them. */
type Selection = { camperId: string; classId: string };

/** The camp's time zone, which decides the day a session's age is taken on. */
async function timeZoneInTx(db: Db, orgId: string): Promise<string> {
  const { rows } = await db.query<{ timezone: string }>('SELECT timezone FROM orgs WHERE id = $1', [orgId]);

  return rows[0]?.timezone ?? 'UTC';
}

/**
 * The household a child belongs to, recorded on the hold (a child with none cannot hold a place). The first by id when the child is in
 * several. The hold is for the child, so the choice does not decide who may hold the class.
 */
async function householdOfInTx(db: Db, personId: string): Promise<string | null> {
  const { rows } = await db.query<{ household_id: string }>(
    'SELECT household_id FROM household_members WHERE person_id = $1 ORDER BY household_id LIMIT 1',
    [personId],
  );

  return rows[0]?.household_id ?? null;
}

/**
 * The series checks a place needs beyond the day's own rule (a place is taken per series, not per day). Refused, with nothing written,
 * when a day of the series is flagged (its dates are outside the session's), when the child already has a place in the series, or
 * when the child has an active place in another series on one of its days. The series is read from the anchor day, not trusted from
 * the form.
 */
async function refuseSeriesPlaceInTx(
  db: Db,
  camperId: string,
  anchorId: string,
  className: string,
  timeZone: string,
): Promise<void> {
  const { rows: anchor } = await db.query<{ class_id: string }>('SELECT class_id FROM class_meetings WHERE id = $1', [
    anchorId,
  ]);
  const seriesId = anchor[0]?.class_id;
  if (seriesId === undefined) {
    throw new RegistrationClassNotFoundError();
  }
  const { rows: flags } = await db.query<{ flagged: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM class_meetings WHERE class_id = $1 AND status = 'active' AND dates_outside_session) AS flagged`,
    [seriesId],
  );
  const flagged = classDatesRefusal(flags[0]?.flagged ?? false);
  if (flagged !== null) {
    throw new RegistrationRefusedError('class_refused', flagged);
  }
  const { rows: placed } = await db.query<{ enrolled: boolean; held: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM enrolments WHERE class_id = $1 AND person_id = $2 AND status IN ('enrolled', 'waitlisted')) AS enrolled,
            EXISTS (SELECT 1 FROM seat_holds WHERE class_id = $1 AND person_id = $2 AND released_at IS NULL AND expires_at > now()) AS held`,
    [seriesId, camperId],
  );
  if (placed[0]?.held) {
    throw new RegistrationRefusedError(
      'class_refused',
      'This child already holds a place in that class. Release that hold first.',
    );
  }
  if (placed[0]?.enrolled) {
    const { rows: names } = await db.query<{ name: string }>(
      `SELECT given_name || ' ' || family_name AS name FROM people WHERE id = $1`,
      [camperId],
    );
    throw new RegistrationRefusedError(
      'class_refused',
      `${names[0]?.name || 'This child'} is already enrolled in ${className}`,
    );
  }
  const { rows: clashes } = await db.query<{ id: string; class_name: string; starts_at: Date; ends_at: Date }>(
    `WITH other AS (
       SELECT e.class_id FROM enrolments e
        WHERE e.person_id = $2 AND e.class_id <> $1 AND e.status IN ('enrolled', 'waitlisted')
       UNION
       SELECT h.class_id FROM seat_holds h
        WHERE h.person_id = $2 AND h.class_id <> $1 AND h.released_at IS NULL AND h.expires_at > now()
     )
     SELECT o.id, o.name AS class_name, o.starts_at, o.ends_at
       FROM other
       JOIN class_meetings o ON o.class_id = other.class_id AND o.status = 'active'
       JOIN class_meetings m ON m.class_id = $1 AND m.status = 'active'
      WHERE tstzrange(m.starts_at, m.ends_at) && tstzrange(o.starts_at, o.ends_at)
      ORDER BY o.starts_at, o.id
      LIMIT 1`,
    [seriesId, camperId],
  );
  const clash = clashes[0];
  if (clash) {
    const decision = {
      kind: 'refuse' as const,
      reason: 'overlap' as const,
      clash: {
        sessionId: clash.id,
        className: clash.class_name,
        startsAt: clash.starts_at.toISOString(),
        endsAt: clash.ends_at.toISOString(),
      },
    };
    throw new RegistrationRefusedError('class_refused', describeRefusal(decision, timeZone));
  }
}

/**
 * Takes one child's place in one class for a registration. Returns the new registration_classes row id. Refuses (throws) with the
 * reason in plain words when the child may not take the class; nothing is written then.
 */
export async function takeClassPlaceInTx(
  db: Db,
  actor: Actor,
  registrationId: string,
  selection: Selection,
): Promise<string> {
  if (!isUuid(selection.camperId) || !isUuid(selection.classId)) {
    throw new RegistrationRefusedError(
      'class_refused',
      'One of the places is not recognised. Choose the classes again.',
    );
  }
  const timeZone = await timeZoneInTx(db, actor.orgId);
  const dateOfBirth = await lockCamper(db, selection.camperId);
  const session = await lockClass(db, selection.classId);
  const datesRefusal = classDatesRefusal(session.datesOutsideSession);
  if (datesRefusal !== null) {
    throw new RegistrationRefusedError('class_refused', datesRefusal);
  }
  await refuseSeriesPlaceInTx(db, selection.camperId, selection.classId, session.facts.className, timeZone);
  // Expired holds give their places back first (and the waitlist takes them), so the seat count below is current.
  await releaseExpiredHoldsInSession(db, session.facts.sessionId, actor);
  const camperActive = await activeFactsFor(db, selection.camperId);
  const decision = decideEnrolment(
    {
      session: session.facts,
      seatsTaken: await countTaken(db, session.facts.sessionId),
      camperDateOfBirth: dateOfBirth,
      sessionDay: toLocalDate(new Date(session.facts.startsAt), timeZone),
      camperActive,
    },
    { waitlistIfFull: true, override: null, actorCanOverride: false },
  );
  if (decision.kind === 'refuse') {
    throw new RegistrationRefusedError('class_refused', describeRefusal(decision, timeZone));
  }

  let holdId: string | null = null;
  let enrolmentId: string | null = null;
  if (decision.status === 'waitlisted') {
    enrolmentId = await insertEnrolment(
      db,
      actor,
      { classId: selection.classId, camperId: selection.camperId },
      session,
      decision,
    );
  } else {
    const householdId = await householdOfInTx(db, selection.camperId);
    if (householdId === null) {
      throw new RegistrationRefusedError('camper_no_household');
    }
    try {
      holdId = (
        await placeHoldInTransaction(db, actor, {
          sessionId: selection.classId,
          householdId,
          personId: selection.camperId,
          expiresAt: holdExpiresAt(new Date()),
        })
      ).id;
    } catch (error) {
      if (isClassError(error, 'hold-exists')) {
        throw new RegistrationRefusedError(
          'class_refused',
          'This child already holds a place in that class. Release that hold first.',
        );
      }
      throw error;
    }
  }

  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO registration_classes
       (org_id, registration_id, class_meeting_id, person_id, hold_id, enrolment_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [actor.orgId, registrationId, selection.classId, selection.camperId, holdId, enrolmentId],
  );

  return rows[0].id;
}

/**
 * Confirmation settles each place. A place still held is released as 'completed' and its enrolment is created through the existing
 * enrolment path (so the capacity rule and its audit entries apply). A hold that ran out (or was released) is taken again: the child
 * gets a place if one is free, or the waitlist. A waitlisted or already-enrolled place is left as it is.
 */
export async function settleClassesInTx(db: Db, actor: Actor, registrationId: string): Promise<void> {
  const timeZone = await timeZoneInTx(db, actor.orgId);
  const { rows } = await db.query<{
    id: string;
    class_meeting_id: string;
    person_id: string;
    hold_id: string | null;
    enrolment_id: string | null;
    hold_active: boolean | null;
  }>(
    `SELECT rc.id, rc.class_meeting_id, rc.person_id, rc.hold_id, rc.enrolment_id,
            (h.released_at IS NULL AND h.expires_at > now()) AS hold_active
       FROM registration_classes rc
       LEFT JOIN seat_holds h ON h.org_id = rc.org_id AND h.id = rc.hold_id
      WHERE rc.registration_id = $1
      ORDER BY rc.created_at, rc.id`,
    [registrationId],
  );

  for (const row of rows) {
    if (row.enrolment_id !== null) {
      continue;
    }
    if (row.hold_id !== null && row.hold_active === true) {
      await db.query(
        `UPDATE seat_holds SET released_at = now(), release_reason = 'completed'
          WHERE org_id = $1 AND id = $2 AND released_at IS NULL`,
        [actor.orgId, row.hold_id],
      );
      await recordAudit(db, {
        actor,
        action: 'hold.release',
        entity: 'seat_hold',
        entityId: row.hold_id,
        data: { sessionId: row.class_meeting_id, reason: 'completed' },
      });
    }
    const enrolment = await enrolAtConfirmation(db, actor, row.class_meeting_id, row.person_id, timeZone);
    await db.query('UPDATE registration_classes SET enrolment_id = $2 WHERE id = $1', [row.id, enrolment]);
  }
}

/** Creates the enrolment for a confirmed place through the existing path. Its refusals become refusals of the confirmation. */
async function enrolAtConfirmation(
  db: Db,
  actor: Actor,
  classId: string,
  personId: string,
  timeZone: string,
): Promise<string> {
  try {
    const enrolment = await enrolInTransaction(db, actor, { classId, camperId: personId }, facts =>
      decideEnrolment(
        { ...facts, sessionDay: toLocalDate(new Date(facts.session.startsAt), timeZone) },
        { waitlistIfFull: true, override: null, actorCanOverride: false },
      ),
    );

    return enrolment.id;
  } catch (error) {
    if (isEnrolmentRefusal(error)) {
      throw new RegistrationRefusedError('class_refused', describeRefusal(error.refusal, timeZone));
    }
    throw error;
  }
}

/**
 * The classes (series) of the camp's sessions among `sessionIds`, with their session. Each class is its series' anchor day (the row the
 * places are made against, with its capacity and age range). A series with no active day is not listed; a flagged one is listed and
 * the placement refuses it (its dates are outside the session's). Row-level security keeps other camps' sessions out.
 */
export async function classLookupsInSessionsTx(
  db: Db,
  orgId: string,
  sessionIds: readonly string[],
): Promise<ClassLookup[]> {
  const valid = sessionIds.filter(isUuid);
  if (valid.length === 0) {
    return [];
  }
  const { rows } = await db.query<{
    class_meeting_id: string;
    session_id: string;
    class_id: string;
    class_name: string;
    starts_at: Date;
    ends_at: Date;
    capacity: number;
    class_age_min: number | null;
    class_age_max: number | null;
    session_name: string;
    price_minor: number | null;
    price_currency: string | null;
    age_min: number | null;
    age_max: number | null;
    discount_type: 'percentage' | 'amount' | null;
    discount_value: number | null;
    discount_until: string | null;
    camp_time_zone: string;
    session_day: string;
    flagged: boolean;
  }>(
    `SELECT anchor.id AS class_meeting_id, cs.session_id AS session_id, cs.id AS class_id, anchor.name AS class_name,
            anchor.starts_at, anchor.ends_at, anchor.capacity, anchor.age_min AS class_age_min, anchor.age_max AS class_age_max,
            p.name AS session_name, p.price_minor, p.price_currency, p.age_min, p.age_max,
            p.discount_type, p.discount_value, to_char(p.discount_until, 'YYYY-MM-DD') AS discount_until, o.timezone AS camp_time_zone,
            COALESCE(p.starts_on::text, (anchor.starts_at AT TIME ZONE o.timezone)::date::text) AS session_day,
            EXISTS (SELECT 1 FROM class_meetings d WHERE d.class_id = cs.id AND d.status = 'active' AND d.dates_outside_session) AS flagged
       FROM classes cs
       JOIN sessions p ON p.id = cs.session_id AND p.org_id = cs.org_id
       JOIN orgs o ON o.id = cs.org_id
       JOIN LATERAL (SELECT s.id, s.name, s.starts_at, s.ends_at, s.capacity, s.age_min, s.age_max
                       FROM class_meetings s WHERE s.class_id = cs.id
                      ORDER BY (s.status = 'active') DESC, s.starts_at, s.id LIMIT 1) anchor ON true
      WHERE cs.org_id = $1 AND cs.session_id = ANY($2::uuid[])
        AND EXISTS (SELECT 1 FROM class_meetings d WHERE d.class_id = cs.id AND d.status = 'active')
      ORDER BY p.id, anchor.starts_at, anchor.id`,
    [orgId, valid],
  );
  const days = await activeDaysInTx(
    db,
    rows.map(r => r.class_id),
  );

  return rows.map(r => ({
    classId: r.class_meeting_id,
    sessionId: r.session_id,
    className: r.class_name ?? '',
    startsAt: r.starts_at.toISOString(),
    endsAt: r.ends_at.toISOString(),
    seriesId: r.class_id,
    occurrences: days.get(r.class_id) ?? [],
    capacity: r.capacity,
    ageRange: { minAge: r.class_age_min ?? 0, maxAge: r.class_age_max ?? MAX_AGE_LIMIT },
    sessionName: r.session_name,
    sessionPrice:
      r.price_minor === null || r.price_currency === null
        ? null
        : { priceMinor: r.price_minor, priceCurrency: r.price_currency },
    sessionDiscount:
      r.discount_type === null || r.discount_value === null || r.discount_until === null
        ? null
        : { type: r.discount_type, value: r.discount_value, until: r.discount_until },
    campTimeZone: r.camp_time_zone,
    sessionAgeRange:
      r.age_min === null && r.age_max === null ? null : { minAge: r.age_min ?? 0, maxAge: r.age_max ?? MAX_AGE_LIMIT },
    sessionDay: r.session_day,
    datesOutsideSession: r.flagged,
  }));
}

/**
 * The facts a placement reads, inside the caller's transaction, in the fixed lock order: the children's rows first (by id), then the
 * classes' rows (by id), the same order an enrolment takes them (a child, then a class). Expired holds give their places back first, so
 * the seat counts are current. Returns the classes with their seats taken, and each child's busy days (enrolled, waitlisted or held).
 */
export async function placementFactsInTx(
  db: Db,
  actor: Actor,
  sessionIds: readonly string[],
  camperIds: readonly string[],
): Promise<PlacementStock> {
  const campers = [...new Set(camperIds.filter(isUuid))].sort();
  await db.query('SELECT id FROM people WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [campers]);
  const lookups = await classLookupsInSessionsTx(db, actor.orgId, sessionIds);
  const classIds = [...new Set(lookups.map(l => l.classId))].sort();
  await db.query('SELECT id FROM class_meetings WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [classIds]);
  for (const classId of classIds) {
    await releaseExpiredHoldsInSession(db, classId, actor);
  }

  return placementStockOf(db, lookups, campers);
}

/** The same facts without locks: what a preview of the placement reads. Expired holds are not counted (the seat function ignores them). */
export async function placementStockTx(
  db: Db,
  orgId: string,
  sessionIds: readonly string[],
  camperIds: readonly string[],
): Promise<PlacementStock> {
  const lookups = await classLookupsInSessionsTx(db, orgId, sessionIds);

  return placementStockOf(db, lookups, [...new Set(camperIds.filter(isUuid))]);
}

/** The seats and busy days for the given classes and children. Seats are read per class (the same count the take uses). */
async function placementStockOf(db: Db, lookups: ClassLookup[], campers: readonly string[]): Promise<PlacementStock> {
  const seats = new Map<string, number>();
  for (const lookup of lookups) {
    seats.set(lookup.classId, await countTaken(db, lookup.classId));
  }
  const busy: Record<string, Span[]> = Object.fromEntries(campers.map(id => [id, [] as Span[]]));
  if (campers.length > 0) {
    const { rows } = await db.query<{ person_id: string; starts_at: Date; ends_at: Date }>(
      `SELECT e.person_id, s.starts_at, s.ends_at
         FROM enrolments e
         JOIN class_meetings s ON s.class_id = e.class_id AND s.status = 'active'
        WHERE e.person_id = ANY($1::uuid[]) AND e.status IN ('enrolled', 'waitlisted')
       UNION ALL
       SELECT h.person_id, s.starts_at, s.ends_at
         FROM seat_holds h
         JOIN class_meetings s ON s.class_id = h.class_id AND s.status = 'active'
        WHERE h.person_id = ANY($1::uuid[]) AND h.released_at IS NULL AND h.expires_at > now()`,
      [campers],
    );
    for (const row of rows) {
      busy[row.person_id]?.push({ startsAt: row.starts_at.toISOString(), endsAt: row.ends_at.toISOString() });
    }
  }

  return { sessions: placementSessions(lookups, seats), busy };
}

/** The active days of each series among `seriesIds`, in start order. A cancelled day takes no place, so it is not checked for overlap. */
async function activeDaysInTx(
  db: Db,
  seriesIds: readonly string[],
): Promise<Map<string, { startsAt: string; endsAt: string }[]>> {
  const days = new Map<string, { startsAt: string; endsAt: string }[]>();
  const unique = [...new Set(seriesIds)];
  if (unique.length === 0) {
    return days;
  }
  const { rows } = await db.query<{ class_id: string; starts_at: Date; ends_at: Date }>(
    `SELECT class_id, starts_at, ends_at FROM class_meetings
      WHERE class_id = ANY($1::uuid[]) AND status = 'active'
      ORDER BY starts_at, id`,
    [unique],
  );
  for (const row of rows) {
    const list = days.get(row.class_id) ?? [];
    list.push({ startsAt: row.starts_at.toISOString(), endsAt: row.ends_at.toISOString() });
    days.set(row.class_id, list);
  }

  return days;
}

/** Records a payment for one child's place. Audits the change without the note's text (a note can name people). */
export async function recordPaymentInTx(
  db: Db,
  actor: Actor,
  registrationClassId: string,
  input: { paid: boolean; note: string | null },
): Promise<void> {
  if (!isUuid(registrationClassId)) {
    throw new RegistrationClassNotFoundError();
  }
  const { rows } = await db.query<{ registration_id: string; class_meeting_id: string }>(
    `UPDATE registration_classes
        SET payment_status = $2,
            payment_note = $3,
            paid_at = CASE WHEN $2 = 'paid' THEN now() ELSE NULL END,
            paid_by = CASE WHEN $2 = 'paid' THEN $4::uuid ELSE NULL END
      WHERE id = $1
      RETURNING registration_id, class_meeting_id`,
    [registrationClassId, input.paid ? 'paid' : 'unpaid', input.note, actor.userId],
  );
  const row = rows[0];
  if (!row) {
    throw new RegistrationClassNotFoundError();
  }
  await recordAudit(db, {
    actor,
    action: 'registration.payment',
    entity: 'registration_class',
    entityId: registrationClassId,
    data: {
      registrationId: row.registration_id,
      sessionId: row.class_meeting_id,
      paymentStatus: input.paid ? 'paid' : 'unpaid',
      hasNote: input.note !== null,
    },
  });
}
