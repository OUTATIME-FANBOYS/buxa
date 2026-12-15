import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import type { Actor } from '@buxa/domain';
import { PgRegistrationRepository } from './PgRegistrationRepository';
import { createRegistrationService, type RegistrationService } from './RegistrationService';
import { RegistrationRefusedError } from './errors';
import { createRegistrationFixture, pgPeopleService, type RegistrationFixture } from './__tests__/registrationFixture';
import { createCredentialService } from '../credentials/createCredentialService';
import { createBadgeCipher, parseBadgeKey } from '../credentials/badgeCipher';
import { PgPeopleRepository } from '../people/PgPeopleRepository';
import { PgMembershipRepository } from '../memberships/PgMembershipRepository';
import { PgAttendanceRepository } from '../attendance/PgAttendanceRepository';
import { PgOrgRepository } from '../orgs/PgOrgRepository';
import { systemClock } from '../shared/clock';
import { createClassService, type ClassService } from '../classes/ClassService';
import { PgClassRepository } from '../classes/PgClassRepository';
import { createSeatHoldService, type SeatHoldService } from '../holds/SeatHoldService';
import { PgSeatHoldRepository } from '../holds/PgSeatHoldRepository';
import { backdateHolds } from '../holds/__tests__/holdFixture';

/** A fixed test key (32 bytes, base64). Never a real key. */
const TEST_KEY = Buffer.alloc(32, 3).toString('base64');
const url = process.env.DATABASE_URL;

// The camper's name and birth date are read from the child's record, so a blank answer is filled from it. One answer set then serves
// every child of the fixture (the lead child's details fill the form, and the guardian on file is the one stored).
const standard = {
  camperFirstName: '',
  camperLastName: '',
  camperBirthDate: '',
  guardianName: 'Byron Lovelace',
  guardianDateOfBirth: '1985-06-15',
  guardianPhone: '555-0100',
  emergencyContactName: 'Mary Somerville',
  emergencyContactPhone: '555-0111',
};

/*
 * Registration by session in Postgres. The family chooses a session and the children; the system places each child in a class of the
 * session (the first class, by start time, with a free place and no clash), or waitlists them on the first class that fits when every
 * class is full. A child's place is a seat hold (15 minutes); confirmation creates the enrolment. Each test has its own camp (see
 * registrationFixture.ts): the session has archery (2 places), swimming (2, overlapping archery), painting (1) and climbing (another day).
 * Needs DATABASE_URL (docs/CONTRIBUTING.md).
 */
describe.skipIf(!url)('registration by session in Postgres', () => {
  const pool = new pg.Pool({ connectionString: url });
  const repo = new PgRegistrationRepository(pool);
  const registration: RegistrationService = createRegistrationService(
    repo,
    credentials =>
      createCredentialService({
        credentials,
        people: new PgPeopleRepository(pool),
        memberships: new PgMembershipRepository(pool),
        attendance: new PgAttendanceRepository(pool),
        orgs: new PgOrgRepository(pool),
        clock: systemClock,
        cipher: createBadgeCipher(() => parseBadgeKey(TEST_KEY)),
      }),
    pgPeopleService(pool),
  );
  const classes: ClassService = createClassService({
    repo: new PgClassRepository(pool),
    timezoneOf: () => Promise.resolve('UTC'),
  });
  const seats: SeatHoldService = createSeatHoldService({
    repo: new PgSeatHoldRepository(pool),
    classes: new PgClassRepository(pool),
    timezoneOf: () => Promise.resolve('UTC'),
    holdMinutesOf: () => Promise.resolve(null),
  });
  const tag = randomBytes(4).toString('hex');

  beforeAll(async () => {
    await migrate(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  /** A camp with a published form covering its session, and the staff actor who records submissions. */
  async function campWithForm(): Promise<{ fx: RegistrationFixture; formId: string; staff: Actor; admin: Actor }> {
    const fx = await createRegistrationFixture(pool, `${tag}${randomBytes(3).toString('hex')}`);
    const admin = fx.actor('admin');
    const staff = fx.actor('staff');
    const form = await registration.createForm(admin, {
      name: 'Summer',
      sessionIds: [fx.sessionId],
      fields: [],
    });
    await registration.publishForm(admin, form.id);

    return { fx, formId: form.id, staff, admin };
  }

  /** Another published form on the same session, so two families can register through different forms. */
  async function secondForm(fx: RegistrationFixture): Promise<string> {
    const admin = fx.actor('admin');
    const form = await registration.createForm(admin, {
      name: 'Other family form',
      sessionIds: [fx.sessionId],
      fields: [],
    });
    await registration.publishForm(admin, form.id);

    return form.id;
  }

  const choose = (camperId: string, sessionId: string) => ({ camperId, sessionId });
  const submit = (formId: string, actor: Actor, selections: { camperId: string; sessionId: string }[]) =>
    registration.submit(actor, formId, { formId, selections, standard, custom: {} });

  /** The registration rows of a form, as staff see them. */
  const rowsOf = async (actor: Actor, formId: string) => registration.listSubmissions(actor, formId);

  /** A child in Ada's household (a sibling), so a registration for them needs no guardian of their own. */
  async function sibling(fx: RegistrationFixture, given: string, dateOfBirth: string): Promise<string> {
    return withOrg(pool, fx.userId, fx.orgId, async db => {
      const person = await db.query<{ id: string }>(
        `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone) VALUES ($1, $2, 'Sibling', $3, '+1 555 0100') RETURNING id`,
        [fx.orgId, given, dateOfBirth],
      );
      await db.query(`INSERT INTO person_roles (org_id, person_id, role) VALUES ($1, $2, 'camper')`, [
        fx.orgId,
        person.rows[0].id,
      ]);
      await db.query(
        `INSERT INTO household_members (org_id, household_id, person_id, relationship)
         SELECT org_id, household_id, $2, 'Child' FROM household_members WHERE person_id = $1`,
        [fx.children.ada, person.rows[0].id],
      );

      return person.rows[0].id;
    });
  }

  /** Sets the camp size of the given classes. The seat triggers still refuse a size that does not hold the seats taken. */
  async function setCapacity(fx: RegistrationFixture, classIds: string[], capacity: number): Promise<void> {
    await withOrg(pool, fx.userId, fx.orgId, db =>
      db.query(`UPDATE class_meetings SET capacity = $2 WHERE id = ANY($1::uuid[])`, [classIds, capacity]),
    );
  }

  /** The count of live seat holds in the camp. */
  async function liveHolds(fx: RegistrationFixture): Promise<number> {
    const { rows } = await withOrg(pool, fx.userId, fx.orgId, db =>
      db.query<{ n: number }>(`SELECT count(*)::int AS n FROM seat_holds WHERE released_at IS NULL`),
    );

    return rows[0].n;
  }

  it('a child takes one place in a session: the first class with a free place is held, and a second registration for the session is refused', async () => {
    const { fx, formId, staff } = await campWithForm();
    const outcome = await submit(formId, staff, [choose(fx.children.ada, fx.sessionId)]);

    const [row] = await rowsOf(staff, formId);
    expect(row.id).toBe(outcome.registrationId);
    expect(row.classes.map(c => [c.classId, c.status, c.paymentStatus])).toEqual([
      [fx.classes.archery, 'held', 'unpaid'],
    ]);
    expect(outcome.placements).toMatchObject([
      { camperId: fx.children.ada, sessionId: fx.sessionId, kind: 'placed', className: 'Archery', message: null },
    ]);
    expect(await liveHolds(fx)).toBe(1);

    // The purchase rule: one place per child per session, however many classes the session has (issue #459).
    await expect(submit(formId, staff, [choose(fx.children.ada, fx.sessionId)])).rejects.toMatchObject({
      reason: 'already_purchased',
    });
    expect(await rowsOf(staff, formId)).toHaveLength(1);
  });

  it('a child whose first class is full is placed in the next class that fits', async () => {
    const { fx, formId, staff } = await campWithForm();
    await setCapacity(fx, [fx.classes.archery], 1);

    await submit(formId, staff, [choose(fx.children.ada, fx.sessionId)]);
    const outcome = await submit(formId, staff, [choose(fx.children.ben, fx.sessionId)]);

    expect(outcome.placements.map(p => [p.camperId, p.kind, p.className])).toEqual([
      [fx.children.ben, 'placed', 'Swimming'],
    ]);
    const rows = await rowsOf(staff, formId);
    expect(rows.find(r => r.classes[0].camperId === fx.children.ben)?.classes[0].classId).toBe(fx.classes.swimming);
  });

  it('a child whose every class is full is waitlisted on the first class that fits their age, and the waitlist says which', async () => {
    const { fx, formId, staff } = await campWithForm();
    await setCapacity(fx, [fx.classes.archery, fx.classes.swimming, fx.classes.painting, fx.classes.climbing], 1);
    await submit(formId, staff, [choose(fx.children.ada, fx.sessionId)]);
    await submit(formId, staff, [choose(fx.children.ben, fx.sessionId)]);
    const cy = await sibling(fx, 'Cy', '2014-06-01');
    await submit(formId, staff, [choose(cy, fx.sessionId)]);
    // Climbing (another day of the session) is the fourth class: its one place is taken by the fourth child.
    const dee = await sibling(fx, 'Dee', '2015-02-02');
    await submit(formId, staff, [choose(dee, fx.sessionId)]);
    const eve = await sibling(fx, 'Eve', '2016-03-03');

    const outcome = await submit(formId, staff, [choose(eve, fx.sessionId)]);

    expect(outcome.placements).toMatchObject([
      { camperId: eve, sessionId: fx.sessionId, kind: 'waitlisted', className: 'Archery', message: null },
    ]);
    const rows = await rowsOf(staff, formId);
    expect(rows.find(r => r.classes[0].camperId === eve)?.classes[0]).toMatchObject({
      classId: fx.classes.archery,
      status: 'waitlisted',
    });
    expect(await liveHolds(fx)).toBe(4);
  }, 30_000);

  it('siblings in one registration each hold their own place in the same class', async () => {
    const { fx, formId, staff } = await campWithForm();
    const cleo = await sibling(fx, 'Cleo', '2014-06-01');

    await submit(formId, staff, [choose(fx.children.ada, fx.sessionId), choose(cleo, fx.sessionId)]);

    const [row] = await rowsOf(staff, formId);
    expect(row.classes).toHaveLength(2);
    expect(row.classes.map(c => [c.camperId, c.classId, c.status])).toEqual(
      expect.arrayContaining([
        [fx.children.ada, fx.classes.archery, 'held'],
        [cleo, fx.classes.archery, 'held'],
      ]),
    );
  });

  it('two families racing for the last place of a class: one holds it, the other is placed in the next class', async () => {
    const { fx, formId, staff } = await campWithForm();
    const otherFormId = await secondForm(fx);
    await setCapacity(fx, [fx.classes.archery], 1);

    // Two forms, so the form lock does not serialise them: only the class and the child rows do.
    await Promise.all([
      submit(formId, staff, [choose(fx.children.ada, fx.sessionId)]),
      submit(otherFormId, staff, [choose(fx.children.ben, fx.sessionId)]),
    ]);

    const placed = [...(await rowsOf(staff, formId)), ...(await rowsOf(staff, otherFormId))].map(r => r.classes[0]);
    expect(placed.map(c => c.status)).toEqual(['held', 'held']);
    expect(placed.filter(c => c.classId === fx.classes.archery)).toHaveLength(1);
    expect(placed.map(c => c.classId)).toContain(fx.classes.swimming);
    expect(await liveHolds(fx)).toBe(2);
  });

  it('confirmation creates one enrolment per held place and releases each hold as completed', async () => {
    const { fx, formId, staff } = await campWithForm();
    await submit(formId, staff, [choose(fx.children.ada, fx.sessionId)]);
    const [row] = await rowsOf(staff, formId);

    await registration.confirm(staff, row.id);

    const enrolments = await withOrg(pool, fx.userId, fx.orgId, db =>
      db.query<{ status: string }>(`SELECT status FROM enrolments WHERE person_id = $1 ORDER BY created_at`, [
        fx.children.ada,
      ]),
    );
    expect(enrolments.rows.map(r => r.status)).toEqual(['enrolled']);
    const holds = await withOrg(pool, fx.userId, fx.orgId, db =>
      db.query<{ release_reason: string | null }>(`SELECT release_reason FROM seat_holds`),
    );
    expect(holds.rows.map(h => h.release_reason)).toEqual(['completed']);
    const [confirmed] = await rowsOf(staff, formId);
    expect(confirmed.classes.map(c => c.status)).toEqual(['enrolled']);
  });

  it('the waitlisted child moves up when a seat frees (their enrolment is cancelled)', async () => {
    const { fx, formId, staff, admin } = await campWithForm();
    await setCapacity(fx, [fx.classes.archery, fx.classes.swimming, fx.classes.painting, fx.classes.climbing], 1);
    const cy = await sibling(fx, 'Cy', '2014-06-01');
    const dee = await sibling(fx, 'Dee', '2015-02-02');
    const eve = await sibling(fx, 'Eve', '2016-03-03');
    await submit(formId, staff, [choose(fx.children.ada, fx.sessionId)]);
    await submit(formId, staff, [choose(fx.children.ben, fx.sessionId)]);
    await submit(formId, staff, [choose(cy, fx.sessionId)]);
    await submit(formId, staff, [choose(dee, fx.sessionId)]);
    await submit(formId, staff, [choose(eve, fx.sessionId)]);

    const before = await rowsOf(staff, formId);
    const ada = before.find(r => r.classes[0].camperId === fx.children.ada);
    await registration.confirm(staff, ada?.id ?? '');
    const adaEnrolment = await withOrg(pool, fx.userId, fx.orgId, db =>
      db.query<{ id: string }>(`SELECT enrolment_id AS id FROM registration_classes WHERE registration_id = $1`, [
        ada?.id ?? '',
      ]),
    );
    await classes.cancelEnrolment(admin, { enrolmentId: adaEnrolment.rows[0].id });

    const eveStatus = await withOrg(pool, fx.userId, fx.orgId, db =>
      db.query<{ status: string }>(`SELECT status FROM enrolments WHERE person_id = $1 AND class_meeting_id = $2`, [
        eve,
        fx.classes.archery,
      ]),
    );
    expect(eveStatus.rows.map(r => r.status)).toEqual(['enrolled']);
  }, 30_000);

  it('the expiry job still frees a hold that ran out before confirmation, and the place shows as expired', async () => {
    const { fx, formId, staff } = await campWithForm();
    await submit(formId, staff, [choose(fx.children.ada, fx.sessionId)]);
    await backdateHolds(pool, 'org_id = $1', [fx.orgId]);

    const sweep = await seats.releaseExpiredHoldsEverywhere();
    expect(sweep.released).toBeGreaterThanOrEqual(1);
    const [row] = await rowsOf(staff, formId);
    expect(row.classes[0].status).toBe('expired');
  });

  it('payment is unpaid by default, and staff mark it paid only with a note, which is kept', async () => {
    const { fx, formId, staff } = await campWithForm();
    await submit(formId, staff, [choose(fx.children.ada, fx.sessionId)]);
    const [row] = await rowsOf(staff, formId);
    const place = row.classes[0];
    expect(place.paymentStatus).toBe('unpaid');

    await expect(registration.recordPayment(staff, place.id, { paid: true, note: null })).rejects.toMatchObject({
      kind: 'registration-invalid',
    });
    await registration.recordPayment(staff, place.id, { paid: true, note: 'Paid by cheque on 3 July' });
    const [paid] = await rowsOf(staff, formId);
    expect(paid.classes[0]).toMatchObject({ paymentStatus: 'paid', paymentNote: 'Paid by cheque on 3 July' });

    const audit = await withOrg(pool, fx.userId, fx.orgId, db =>
      db.query<{ data: { hasNote: boolean } }>(`SELECT data FROM audit_log WHERE action = 'registration.payment'`),
    );
    expect(audit.rows[0].data.hasNote).toBe(true);
    expect(JSON.stringify(audit.rows[0].data)).not.toContain('cheque');
  });

  it('the request role has no hard delete on a registration class, and a viewer cannot submit or record a payment', async () => {
    const { fx, formId, staff } = await campWithForm();
    const viewer: Actor = { userId: fx.userId, orgId: fx.orgId, role: 'viewer' };
    await expect(submit(formId, viewer, [choose(fx.children.ada, fx.sessionId)])).rejects.toMatchObject({
      statusCode: 403,
    });
    await submit(formId, staff, [choose(fx.children.ada, fx.sessionId)]);
    const [row] = await rowsOf(staff, formId);
    await expect(
      registration.recordPayment(viewer, row.classes[0].id, { paid: false, note: null }),
    ).rejects.toMatchObject({
      statusCode: 403,
    });

    const del = await pool.query<{ d: boolean }>(
      `SELECT has_table_privilege('buxa_app', 'registration_classes', 'DELETE') AS d`,
    );
    expect(del.rows[0].d).toBe(false);
  });

  it('a refused place (an unpublished form) writes nothing at all', async () => {
    const fx = await createRegistrationFixture(pool, `${tag}${randomBytes(3).toString('hex')}`);
    const staff = fx.actor('staff');
    const form = await registration.createForm(fx.actor('admin'), {
      name: 'Not yet',
      sessionIds: [fx.sessionId],
      fields: [],
    });
    await expect(submit(form.id, staff, [choose(fx.children.ada, fx.sessionId)])).rejects.toBeInstanceOf(
      RegistrationRefusedError,
    );
    const count = await withOrg(pool, fx.userId, fx.orgId, db =>
      db.query<{ n: number }>(`SELECT count(*)::int AS n FROM registration_classes`),
    );
    expect(count.rows[0].n).toBe(0);
  });

  it('a session whose classes are flagged for their dates takes no place: refused with the owner-approved message, and nothing is written', async () => {
    const { fx, formId, staff, admin } = await campWithForm();
    // Shrink the session to days none of its classes fall on. Nobody is on a class yet, so the change is allowed and flags them all.
    const session = await classes.getSession(admin, fx.sessionId);
    if (!session.ok) {
      throw new Error(session.failure.message);
    }
    const shrunk = await classes.updateSession(admin, fx.sessionId, {
      name: session.value.name,
      description: session.value.description,
      startsOn: '2027-07-01',
      endsOn: '2027-07-05',
      isPublic: session.value.isPublic,
    });
    expect(shrunk.ok).toBe(true);

    const attempt = submit(formId, staff, [choose(fx.children.ada, fx.sessionId)]);

    await expect(attempt).rejects.toBeInstanceOf(RegistrationRefusedError);
    await expect(attempt).rejects.toThrow("This class falls outside its session's dates. Fix its dates first.");
    expect(await rowsOf(staff, formId)).toEqual([]);
  });

  it('a series of three days takes one place in the session, confirming enrols the child once, and a second registration is refused', async () => {
    const { fx, formId, staff, admin } = await campWithForm();
    // Three days (Sat, Sun, Mon) inside the session's dates, one series at its own location. Its first day is the earliest in the session.
    const made = await classes.addSeries(admin, fx.sessionId, {
      name: 'Art Camp',
      ageRange: { minAge: 3, maxAge: 15 },
      capacity: 5,
      location: 'Studio',
      instructorIds: [],
      weekdays: [6, 7, 1],
      startsAt: '2027-07-10T09:00',
      endsAt: '2027-07-12T11:00',
    });
    if (!made.ok) {
      throw new Error(made.failure.message);
    }
    expect(made.value.occurrenceCount).toBe(3);
    const anchor = made.value.anchorClassId;
    /** Rows of the series, counted by its key (class_id), for this child. */
    const seriesRows = (table: 'seat_holds' | 'enrolments', extra: string) =>
      withOrg(pool, fx.userId, fx.orgId, db =>
        db.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM ${table} t JOIN class_meetings s ON s.id = $1 AND s.class_id = t.class_id
            WHERE t.person_id = $2 ${extra}`,
          [anchor, fx.children.ada],
        ),
      ).then(r => r.rows[0].n);

    const outcome = await submit(formId, staff, [choose(fx.children.ada, fx.sessionId)]);
    expect(outcome.placements[0]).toMatchObject({ kind: 'placed', className: 'Art Camp' });
    expect(await seriesRows('seat_holds', 'AND t.released_at IS NULL')).toBe(1);

    const [first] = await rowsOf(staff, formId);
    if (!first) {
      throw new Error('no registration was recorded');
    }
    await registration.confirm(staff, first.id);
    expect(await seriesRows('enrolments', "AND t.status = 'enrolled'")).toBe(1);

    // The same child cannot buy the session again, from another family (issue #459).
    await expect(submit(formId, staff, [choose(fx.children.ada, fx.sessionId)])).rejects.toMatchObject({
      reason: 'already_purchased',
    });
    expect(await seriesRows('enrolments', "AND t.status = 'enrolled'")).toBe(1);
  });
});
