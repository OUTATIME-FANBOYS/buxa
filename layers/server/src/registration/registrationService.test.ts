import { describe, expect, it } from 'vitest';
import type { Actor, Role } from '@buxa/domain';
import { createRegistrationService } from './RegistrationService';
import { InMemoryRegistrationRepository } from './InMemoryRegistrationRepository';
import { InMemoryCredentialRepository } from '../credentials/InMemoryCredentialRepository';
import { adaFixture, benFixture, registrantPeople } from './__tests__/registrantPeople';
import { InMemoryDatabase } from '../people/InMemoryDatabase';
import {
  RegistrationClassNotFoundError,
  RegistrationFormNotFoundError,
  RegistrationInvalidError,
  RegistrationNotFoundError,
  RegistrationRefusedError,
} from './errors';

const CAMP_A = '11111111-1111-4111-8111-111111111111';
const CAMP_B = '22222222-2222-4222-8222-222222222222';
const SESSION_A = 'aaaaaaaa-0000-4000-8000-000000000001';
const SESSION_A2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const SESSION_B = 'bbbbbbbb-0000-4000-8000-000000000001';
const SESSION_C = 'aaaaaaaa-0000-4000-8000-000000000003';
const SESSION_W = 'aaaaaaaa-0000-4000-8000-000000000004';
// The classes of the camp's sessions (one row per class: its anchor day). The family chooses the session; placement picks the class.
// Archery (one place) and Painting (two places) run in SESSION_A and do not overlap. Climbing is SESSION_A2's only class (two places).
// Tiny Tots is for ages 3 to 5 only. Pottery (one place) overlaps Archery in SESSION_W.
const CLASS_A1 = 'cccccccc-0000-4000-8000-00000000000a';
const CLASS_A3 = 'cccccccc-0000-4000-8000-00000000000c';
const CLASS_A4 = 'cccccccc-0000-4000-8000-00000000000d';
const CLASS_C = 'cccccccc-0000-4000-8000-00000000000f';
const CLASS_W = 'cccccccc-0000-4000-8000-000000000010';
const CLASS_B = 'cccccccc-0000-4000-8000-00000000000e';
const CAMPER_ADA = '5e6f7a8b-1111-4a2b-8c3d-4e5f6a7b8c9d';
const CAMPER_BEN = '5e6f7a8b-2222-4a2b-8c3d-4e5f6a7b8c9d';
const GUARDIAN_ADA = '5e6f7a8b-3333-4a2b-8c3d-4e5f6a7b8c9d';
const GUARDIAN_BEN = '5e6f7a8b-4444-4a2b-8c3d-4e5f6a7b8c9d';

const ALL_AGES = { minAge: 0, maxAge: 120 };

/** One class of a session: its anchor day (its only day here), its camp size and its age range. */
const lookup = (
  classId: string,
  sessionId: string,
  className: string,
  startsAt: string,
  endsAt: string,
  capacity = 2,
  ageRange = ALL_AGES,
) => ({
  classId,
  sessionId,
  className,
  startsAt,
  endsAt,
  seriesId: classId,
  occurrences: [{ startsAt, endsAt }],
  capacity,
  ageRange,
  sessionName: 'Winter Camp',
  sessionPrice: null,
  sessionDiscount: null,
  campTimeZone: 'UTC',
  sessionAgeRange: null,
  sessionDay: '2027-07-10',
});

const CLASSES = {
  [CAMP_A]: [
    lookup(CLASS_A1, SESSION_A, 'Archery', '2027-07-10T10:00:00.000Z', '2027-07-10T11:00:00.000Z', 1),
    lookup(CLASS_A3, SESSION_A, 'Painting', '2027-07-10T13:00:00.000Z', '2027-07-10T14:00:00.000Z', 2),
    lookup(CLASS_A4, SESSION_A2, 'Climbing', '2027-07-11T10:00:00.000Z', '2027-07-11T11:00:00.000Z', 2),
    lookup(CLASS_C, SESSION_C, 'Tiny Tots', '2027-07-10T09:00:00.000Z', '2027-07-10T10:00:00.000Z', 2, {
      minAge: 3,
      maxAge: 5,
    }),
    lookup(CLASS_W, SESSION_W, 'Pottery', '2027-07-10T10:00:00.000Z', '2027-07-10T11:00:00.000Z', 1),
  ],
  [CAMP_B]: [lookup(CLASS_B, SESSION_B, 'Kayaking', '2027-07-10T10:00:00.000Z', '2027-07-10T11:00:00.000Z')],
};

/** `teacher` is a viewer whose person is an instructor: the instructor view. */
const as = (role: Role | 'teacher', orgId = CAMP_A): Actor =>
  role === 'teacher'
    ? { userId: `user-${role}`, orgId, role: 'viewer', instructor: true }
    : { userId: `user-${role}`, orgId, role };

const formInput = {
  name: 'Summer 2027',
  sessionIds: [SESSION_A],
  fields: [
    { kind: 'choice', key: 'swim', label: 'Swim level', required: true, options: ['None', 'Beginner'] },
    { kind: 'yes_no', key: 'photos', label: 'Photo consent', required: true },
  ],
};

const standard = {
  camperFirstName: 'Ada',
  camperLastName: 'Lovelace',
  camperBirthDate: '2014-03-09',
  guardianName: 'Byron Lovelace',
  guardianDateOfBirth: '1979-11-02',
  guardianPhone: '555-0100',
};
/** Ben's answers: the camper's name and date of birth are his own, read from his record. */
const benStandard = { ...standard, camperFirstName: 'Ben', camperLastName: 'Carrow', camperBirthDate: '2013-05-01' };

/** These tests have no camper in their registrations, so no badge may be issued. */
function failNoBadges(): never {
  throw new Error('no badge expected in this test');
}

function setup() {
  const repo = new InMemoryRegistrationRepository(
    {
      [CAMP_A]: [SESSION_A, SESSION_A2, SESSION_C, SESSION_W],
      [CAMP_B]: [SESSION_B],
    },
    undefined,
    new InMemoryCredentialRepository(new InMemoryDatabase()),
    CLASSES,
  );

  const people = registrantPeople([adaFixture(CAMPER_ADA, GUARDIAN_ADA), benFixture(CAMPER_BEN, GUARDIAN_BEN)]);

  return { repo, service: createRegistrationService(repo, () => failNoBadges(), people) };
}

describe('registration service: permissions', () => {
  it('a viewer cannot read forms or submissions, and cannot manage or submit', async () => {
    const { service } = setup();
    const owner = as('owner');
    const form = await service.createForm(owner, formInput);
    const viewer = as('viewer');

    await expect(service.listForms(viewer)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.listSubmissions(viewer, form.id)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.createForm(viewer, formInput)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.publishForm(viewer, form.id)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.submit(viewer, form.id, {})).rejects.toMatchObject({ statusCode: 403 });
  });

  it('staff can read and submit but not create or publish a form', async () => {
    const { service } = setup();
    const form = await service.createForm(as('admin'), formInput);
    const staff = as('staff');

    await expect(service.listForms(staff)).resolves.toHaveLength(1);
    await expect(service.createForm(staff, formInput)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.publishForm(staff, form.id)).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('registration service: forms', () => {
  it('validates the form with the contract and reports field names', async () => {
    const { service } = setup();
    const bad = { ...formInput, fields: [{ ...formInput.fields[0], key: 'Swim Level' }] };
    await expect(service.createForm(as('admin'), bad)).rejects.toBeInstanceOf(RegistrationInvalidError);
  });

  it('refuses a session that is in another camp', async () => {
    const { service } = setup();
    await expect(service.createForm(as('admin'), { ...formInput, sessionIds: [SESSION_B] })).rejects.toMatchObject({
      kind: 'registration-session-not-found',
    });
  });

  it('a publish freezes the draft as version 1, and later edits do not change it', async () => {
    const { service } = setup();
    const admin = as('admin');
    const form = await service.createForm(admin, formInput);
    expect(form.publishedVersion).toBeNull();

    const published = await service.publishForm(admin, form.id);
    expect(published.publishedVersion).toBe(1);

    await service.updateForm(admin, form.id, { ...formInput, name: 'Renamed' });
    const again = await service.publishForm(admin, form.id);
    expect(again.publishedVersion).toBe(2);
  });

  it('a form in another camp is not found', async () => {
    const { service } = setup();
    const form = await service.createForm(as('admin', CAMP_B), { ...formInput, sessionIds: [SESSION_B] });
    await expect(service.getForm(as('admin'), form.id)).rejects.toBeInstanceOf(RegistrationFormNotFoundError);
    await expect(service.listSubmissions(as('admin'), form.id)).rejects.toBeInstanceOf(RegistrationFormNotFoundError);
  });
});

describe('registration service: submissions', () => {
  async function publishedForm(sessionIds = [SESSION_A]) {
    const { repo, service } = setup();
    const admin = as('admin');
    const form = await service.createForm(admin, { ...formInput, sessionIds });
    await service.publishForm(admin, form.id);

    return { repo, service, formId: form.id };
  }

  /** One registration for the sessions named, all for one child (Ada by default). The family chooses sessions; the class is placed. */
  const submission = (formId: string, sessionIds: string[] = [SESSION_A], camperId = CAMPER_ADA) => ({
    formId,
    selections: sessionIds.map(sessionId => ({ camperId, sessionId })),
    standard,
    custom: { swim: 'Beginner', photos: 'yes', allergies: '  ' },
  });

  it('refuses a form that was never published, and writes nothing', async () => {
    const { service } = setup();
    const form = await service.createForm(as('admin'), formInput);
    await expect(service.submit(as('staff'), form.id, submission(form.id))).rejects.toBeInstanceOf(
      RegistrationRefusedError,
    );
    await expect(service.listSubmissions(as('staff'), form.id)).resolves.toEqual([]);
  });

  it('saves a guardian’s new email only for an admin or the owner, and writes nothing otherwise', async () => {
    const { service, formId } = await publishedForm();
    const withEmail = { ...submission(formId), standard: { ...standard, guardianEmail: 'byron@example.test' } };

    await expect(service.submit(as('staff'), formId, withEmail)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.listSubmissions(as('staff'), formId)).resolves.toEqual([]);
    await expect(service.submit(as('admin'), formId, withEmail)).resolves.toBeDefined();
  });

  it('places the child in the first class of the session with a free place, and reports the placement', async () => {
    const { service, formId } = await publishedForm();
    const outcome = await service.submit(as('staff'), formId, submission(formId));

    expect(outcome.placements).toMatchObject([
      { camperId: CAMPER_ADA, sessionId: SESSION_A, kind: 'placed', className: 'Archery', message: null },
    ]);
    const [row] = await service.listSubmissions(as('staff'), formId);
    expect(row.id).toBe(outcome.registrationId);
    expect(row.formVersion).toBe(1);
    expect(row.standard.camperFirstName).toBe('Ada');
    expect(row.custom).toEqual({ swim: 'Beginner', photos: true });
    expect(row.classes.map(c => c.classId)).toEqual([CLASS_A1]);
  });

  it('records sessions of one form under one registration, one place per session', async () => {
    const { service, formId } = await publishedForm([SESSION_A, SESSION_A2]);
    const outcome = await service.submit(as('staff'), formId, submission(formId, [SESSION_A, SESSION_A2]));

    expect(outcome.placements.map(p => [p.sessionId, p.className])).toEqual([
      [SESSION_A, 'Archery'],
      [SESSION_A2, 'Climbing'],
    ]);
    const [row] = await service.listSubmissions(as('staff'), formId);
    expect(row.sessions.map(s => s.sessionId).sort()).toEqual([SESSION_A, SESSION_A2].sort());
    expect(row.classes.map(c => c.classId).sort()).toEqual([CLASS_A1, CLASS_A4].sort());
  });

  it('refuses a session that is outside the form, and writes nothing', async () => {
    const { service, formId } = await publishedForm([SESSION_A]);
    await expect(service.submit(as('staff'), formId, submission(formId, [SESSION_A2]))).rejects.toMatchObject({
      reason: 'session_not_in_form',
    });
    await expect(service.listSubmissions(as('staff'), formId)).resolves.toEqual([]);
  });

  it('refuses a session that is not in this camp', async () => {
    const { service, formId } = await publishedForm([SESSION_A]);
    await expect(service.submit(as('staff'), formId, submission(formId, [SESSION_B]))).rejects.toBeInstanceOf(
      RegistrationClassNotFoundError,
    );
  });

  it('refuses the same session twice for one child as one choice, and records it once', async () => {
    const { service, formId } = await publishedForm();
    const outcome = await service.submit(as('staff'), formId, submission(formId, [SESSION_A, SESSION_A]));
    expect(outcome.placements).toHaveLength(1);
  });

  it('does not accept a changed camper name or date of birth: those come from the person record', async () => {
    const { service, formId } = await publishedForm();
    const changed = {
      ...submission(formId),
      standard: { ...standard, camperFirstName: 'Grace', camperBirthDate: '2010-01-01' },
    };
    const error = await service.submit(as('staff'), formId, changed).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RegistrationInvalidError);
    expect(Object.keys((error as RegistrationInvalidError).fieldErrors).sort()).toEqual([
      'standard.camperBirthDate',
      'standard.camperFirstName',
    ]);
  });

  it('re-validates the answers on the server and reports the field that is wrong', async () => {
    const { service, formId } = await publishedForm();
    const bad = { ...submission(formId), standard: { ...standard, guardianPhone: '' }, custom: { photos: 'yes' } };
    const error = await service.submit(as('staff'), formId, bad).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RegistrationInvalidError);
    expect(Object.keys((error as RegistrationInvalidError).fieldErrors).sort()).toEqual([
      'custom.swim',
      'standard.guardianPhone',
    ]);
  });

  it('refuses a parent or guardian with no date of birth, or no phone, with a field message and writes nothing', async () => {
    const { service, formId } = await publishedForm();
    const noBirth = { ...submission(formId), standard: { ...standard, guardianDateOfBirth: '' } };
    const noBirthError = await service.submit(as('staff'), formId, noBirth).catch((e: unknown) => e);
    expect(noBirthError).toBeInstanceOf(RegistrationInvalidError);
    expect((noBirthError as RegistrationInvalidError).fieldErrors['standard.guardianDateOfBirth']).toBe(
      'Enter the date of birth.',
    );

    const badPhone = { ...submission(formId), standard: { ...standard, guardianPhone: 'call me' } };
    const phoneError = await service.submit(as('staff'), formId, badPhone).catch((e: unknown) => e);
    expect((phoneError as RegistrationInvalidError).fieldErrors['standard.guardianPhone']).toBe(
      'Enter a phone number with at least 7 digits.',
    );
  });

  it('ignores a form id in the body that differs from the route, because the route id is used', async () => {
    const { service, formId } = await publishedForm();
    await expect(
      service.submit(as('staff'), formId, { ...submission(formId), formId: SESSION_B }),
    ).resolves.toHaveProperty('placements', expect.any(Array));
  });
});

describe('registration service: confirmation', () => {
  async function recorded() {
    const { service } = setup();
    const admin = as('admin');
    const form = await service.createForm(admin, formInput);
    await service.publishForm(admin, form.id);
    const { registrationId: id } = await service.submit(as('staff'), form.id, {
      formId: form.id,
      selections: [{ camperId: CAMPER_ADA, sessionId: SESSION_A }],
      standard,
      custom: { swim: 'Beginner', photos: 'yes' },
    });

    return { service, formId: form.id, id };
  }

  it('a recorded registration is pending until a staff member confirms it', async () => {
    const { service, formId, id } = await recorded();
    const [before] = await service.listSubmissions(as('staff'), formId);
    expect(before).toMatchObject({ id, status: 'pending', confirmedAt: null });

    await service.confirm(as('staff'), id);
    const [after] = await service.listSubmissions(as('staff'), formId);
    expect(after.status).toBe('confirmed');
    expect(after.confirmedAt).not.toBeNull();
  });

  it('staff can confirm', async () => {
    const { service, id } = await recorded();
    await expect(service.confirm(as('staff'), id)).resolves.toEqual({ badgesIssued: 0, badgeNote: null });
  });

  it('a viewer cannot confirm, and the registration stays pending', async () => {
    const { service, formId, id } = await recorded();
    await expect(service.confirm(as('viewer'), id)).rejects.toMatchObject({ statusCode: 403 });
    const [row] = await service.listSubmissions(as('staff'), formId);
    expect(row.status).toBe('pending');
  });

  it('a payment is recorded by staff: unpaid by default, and marked paid only with a note', async () => {
    const { service, formId } = await recorded();
    const [row] = await service.listSubmissions(as('staff'), formId);
    const place = row.classes[0];
    expect(place).toMatchObject({ status: 'held', paymentStatus: 'unpaid' });

    await expect(service.recordPayment(as('staff'), place.id, { paid: true, note: '  ' })).rejects.toBeInstanceOf(
      RegistrationInvalidError,
    );
    await service.recordPayment(as('staff'), place.id, { paid: true, note: 'Cheque 1042' });
    const [paid] = await service.listSubmissions(as('staff'), formId);
    expect(paid.classes[0]).toMatchObject({ paymentStatus: 'paid', paymentNote: 'Cheque 1042' });
  });

  it('a viewer cannot record a payment', async () => {
    const { service, formId } = await recorded();
    const [row] = await service.listSubmissions(as('staff'), formId);
    await expect(
      service.recordPayment(as('viewer'), row.classes[0].id, { paid: false, note: null }),
    ).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('a second confirmation is refused', async () => {
    const { service, id } = await recorded();
    await service.confirm(as('staff'), id);
    await expect(service.confirm(as('staff'), id)).rejects.toMatchObject({
      kind: 'registration-refused',
      reason: 'already_confirmed',
    });
  });

  it('a registration in another camp, or an unknown id, is not found', async () => {
    const { service, id } = await recorded();
    await expect(service.confirm(as('staff', CAMP_B), id)).rejects.toBeInstanceOf(RegistrationNotFoundError);
    await expect(service.confirm(as('staff'), 'not-a-uuid')).rejects.toBeInstanceOf(RegistrationNotFoundError);
  });
});

describe('registration service: lifecycle (withdraw, archive, delete)', () => {
  async function withRegistration() {
    const { repo, service } = setup();
    const admin = as('admin');
    const form = await service.createForm(admin, formInput);
    await service.publishForm(admin, form.id);
    const submit = () =>
      service.submit(as('staff'), form.id, {
        formId: form.id,
        selections: [{ camperId: CAMPER_ADA, sessionId: SESSION_A }],
        standard,
        custom: { swim: 'Beginner', photos: 'yes' },
      });
    const id = (await submit()).registrationId;

    return { repo, service, formId: form.id, id, submit };
  }

  it('a session that is a draft or archived refuses a registration, and the refusal says so', async () => {
    const { repo, service, formId } = await withRegistration();
    repo.closedSessionIds.add(SESSION_A);

    await expect(
      service.submit(as('staff'), formId, {
        formId,
        selections: [{ camperId: CAMPER_BEN, sessionId: SESSION_A }],
        standard: benStandard,
        custom: { swim: 'Beginner', photos: 'yes' },
      }),
    ).rejects.toMatchObject({ kind: 'registration-refused', reason: 'session_not_open' });
    await expect(service.listSubmissions(as('staff'), formId)).resolves.toHaveLength(1);

    repo.closedSessionIds.delete(SESSION_A);
    await expect(
      service.submit(as('staff'), formId, {
        formId,
        selections: [{ camperId: CAMPER_BEN, sessionId: SESSION_A }],
        standard: benStandard,
        custom: { swim: 'Beginner', photos: 'yes' },
      }),
    ).resolves.toHaveProperty('registrationId', expect.any(String));
  });

  it('withdraw keeps the record, cancels its places, and a second withdraw is refused', async () => {
    const { service, formId, id } = await withRegistration();

    await service.withdraw(as('staff'), id);

    const [row] = await service.listSubmissions(as('staff'), formId);
    expect(row).toMatchObject({ id, status: 'withdrawn' });
    expect(row.withdrawnAt).not.toBeNull();
    expect(row.standard.camperFirstName).toBe('Ada');
    expect(row.classes.every(c => c.status !== 'held')).toBe(true);
    await expect(service.withdraw(as('staff'), id)).rejects.toMatchObject({ reason: 'already_withdrawn' });
  });

  it('a withdrawn registration cannot be confirmed', async () => {
    const { service, id } = await withRegistration();
    await service.withdraw(as('staff'), id);
    await expect(service.confirm(as('staff'), id)).rejects.toMatchObject({ reason: 'not_pending' });
  });

  it('archive flags the registration and unarchive clears it; it is kept either way', async () => {
    const { service, formId, id } = await withRegistration();

    await service.archive(as('staff'), id);
    expect((await service.listSubmissions(as('staff'), formId))[0].archivedAt).not.toBeNull();

    await service.unarchive(as('staff'), id);
    expect((await service.listSubmissions(as('staff'), formId))[0].archivedAt).toBeNull();
  });

  it('delete erases the registration with its answers, for an admin and for the owner', async () => {
    const { service, formId, id, submit } = await withRegistration();
    await service.erase(as('admin'), id);
    await expect(service.listSubmissions(as('staff'), formId)).resolves.toEqual([]);

    const second = (await submit()).registrationId;
    await service.erase(as('owner'), second);
    await expect(service.listSubmissions(as('staff'), formId)).resolves.toEqual([]);
  });

  it('delete is refused for staff, a viewer and a teacher, and the registration stays', async () => {
    const { service, formId, id } = await withRegistration();
    for (const role of ['staff', 'viewer', 'teacher'] as const) {
      await expect(service.erase(as(role), id)).rejects.toMatchObject({ statusCode: 403 });
    }
    await expect(service.listSubmissions(as('staff'), formId)).resolves.toHaveLength(1);
  });

  it('withdraw and archive are for staff and above: a viewer and a teacher are refused', async () => {
    const { service, id } = await withRegistration();
    for (const role of ['viewer', 'teacher'] as const) {
      await expect(service.withdraw(as(role), id)).rejects.toMatchObject({ statusCode: 403 });
      await expect(service.archive(as(role), id)).rejects.toMatchObject({ statusCode: 403 });
      await expect(service.unarchive(as(role), id)).rejects.toMatchObject({ statusCode: 403 });
    }
  });

  it('a registration of another camp, or a malformed id, is not found', async () => {
    const { service, id } = await withRegistration();
    await expect(service.withdraw(as('admin', CAMP_B), id)).rejects.toBeInstanceOf(RegistrationNotFoundError);
    await expect(service.erase(as('admin'), 'not-a-uuid')).rejects.toBeInstanceOf(RegistrationNotFoundError);
  });
});

describe('registration service: placement (the family chooses a session, the class is placed)', () => {
  async function publishedForm(sessionIds = [SESSION_A]) {
    const { repo, service } = setup();
    const admin = as('admin');
    const form = await service.createForm(admin, { ...formInput, sessionIds });
    await service.publishForm(admin, form.id);

    return { repo, service, formId: form.id };
  }

  const picks = (...pairs: [string, string][]) => pairs.map(([camperId, sessionId]) => ({ camperId, sessionId }));

  /** The registration for the picks: the first child is the lead (their details fill the form). */
  const registration = (formId: string, selections: { camperId: string; sessionId: string }[]) => ({
    formId,
    selections,
    standard,
    custom: { swim: 'Beginner', photos: 'yes' },
  });

  it('waitlists a child when every class of the session is full, and says which class', async () => {
    const { service, formId } = await publishedForm([SESSION_W]);
    await service.submit(as('staff'), formId, registration(formId, picks([CAMPER_ADA, SESSION_W])));

    const outcome = await service.submit(as('staff'), formId, {
      ...registration(formId, picks([CAMPER_BEN, SESSION_W])),
      standard: benStandard,
    });
    expect(outcome.placements).toMatchObject([
      { camperId: CAMPER_BEN, sessionId: SESSION_W, kind: 'waitlisted', className: 'Pottery', message: null },
    ]);
  });

  it('places a child in the next eligible class when the preferred one is full', async () => {
    const { service, formId } = await publishedForm();
    // Ada is placed first (the lower camper id), so she takes Archery, the only place in the first class.
    const outcome = await service.submit(
      as('staff'),
      formId,
      registration(formId, picks([CAMPER_ADA, SESSION_A], [CAMPER_BEN, SESSION_A])),
    );
    expect(outcome.placements.map(p => [p.camperId, p.kind, p.className])).toEqual([
      [CAMPER_ADA, 'placed', 'Archery'],
      [CAMPER_BEN, 'placed', 'Painting'],
    ]);
  });

  it('gives each child in one registration their own place in the same class', async () => {
    const { service, formId } = await publishedForm([SESSION_A2]);
    const outcome = await service.submit(
      as('staff'),
      formId,
      registration(formId, picks([CAMPER_ADA, SESSION_A2], [CAMPER_BEN, SESSION_A2])),
    );
    expect(outcome.placements.map(p => [p.kind, p.className])).toEqual([
      ['placed', 'Climbing'],
      ['placed', 'Climbing'],
    ]);
    const [row] = await service.listSubmissions(as('staff'), formId);
    expect(row.classes).toHaveLength(2);
  });

  it('refuses a child no class of the session fits, with a sentence that names the child and the session, and writes nothing', async () => {
    const { service, formId } = await publishedForm([SESSION_C]);
    const error = await service
      .submit(as('staff'), formId, registration(formId, picks([CAMPER_ADA, SESSION_C])))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(RegistrationRefusedError);
    expect((error as Error).message).toBe("No class in Winter Camp fits Ada Lovelace's age.");
    await expect(service.listSubmissions(as('staff'), formId)).resolves.toEqual([]);
  });

  it('refuses a registration whose two sessions clash for the child, and writes nothing', async () => {
    const { service, formId } = await publishedForm([SESSION_A, SESSION_W]);
    // Archery (SESSION_A) and Pottery (SESSION_W) run at the same time: Ada can take one, not both.
    const error = await service
      .submit(as('staff'), formId, registration(formId, picks([CAMPER_ADA, SESSION_A], [CAMPER_ADA, SESSION_W])))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(RegistrationRefusedError);
    expect((error as Error).message).toContain('clashes');
    await expect(service.listSubmissions(as('staff'), formId)).resolves.toEqual([]);
  });

  it('keeps the one-purchase-per-session rule: a second registration for the same session is refused', async () => {
    const { service, formId } = await publishedForm();
    await service.submit(as('staff'), formId, registration(formId, picks([CAMPER_ADA, SESSION_A])));

    await expect(
      service.submit(as('staff'), formId, registration(formId, picks([CAMPER_ADA, SESSION_A]))),
    ).rejects.toMatchObject({ reason: 'already_purchased' });
  });

  it('the preview gives the placement the submission then records, for the same choices', async () => {
    const { service, formId } = await publishedForm([SESSION_A]);
    const chosen = picks([CAMPER_ADA, SESSION_A], [CAMPER_BEN, SESSION_A]);
    const preview = await service.previewPlacement(as('staff'), formId, chosen);
    const outcome = await service.submit(as('staff'), formId, registration(formId, chosen));

    expect(preview).toEqual(outcome.placements);
    expect(preview.map(p => p.className)).toEqual(['Archery', 'Painting']);
  });

  it('a preview writes nothing and refuses a session outside the form', async () => {
    const { service, formId } = await publishedForm([SESSION_A]);
    await expect(service.previewPlacement(as('staff'), formId, picks([CAMPER_ADA, SESSION_A2]))).rejects.toMatchObject({
      reason: 'session_not_in_form',
    });
    await expect(service.listSubmissions(as('staff'), formId)).resolves.toEqual([]);
  });
});
