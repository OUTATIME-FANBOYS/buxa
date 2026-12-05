import { describe, expect, it } from 'vitest';
import type { Actor } from '@buxa/domain';
import { createRegistrationService } from './RegistrationService';
import { InMemoryRegistrationRepository } from './InMemoryRegistrationRepository';
import { InMemoryCredentialRepository } from '../credentials/InMemoryCredentialRepository';
import { adaFixture, benFixture, registrantPeople } from './__tests__/registrantPeople';
import { InMemoryDatabase } from '../people/InMemoryDatabase';
import type { ClassLookup } from './RegistrationRepository';

// Session rules (issue #459): a child buys a session once, and may buy it only inside its age range. The session holds the price and
// the range; its classes hold the times. Ada was born 2014-03-09, so she is 13 on the day the sessions start (2027-07-10).

const CAMP = '11111111-1111-4111-8111-111111111111';
const SESSION_OPEN = 'aaaaaaaa-0000-4000-8000-0000000000a1';
const SESSION_YOUNG = 'aaaaaaaa-0000-4000-8000-0000000000a2';
const CLASS_OPEN_1 = 'cccccccc-0000-4000-8000-0000000000e1';
const CLASS_OPEN_2 = 'cccccccc-0000-4000-8000-0000000000e2';
const CLASS_YOUNG = 'cccccccc-0000-4000-8000-0000000000e3';
const ADA = '5e6f7a8b-1111-4a2b-8c3d-4e5f6a7b8c9d';
const BEN = '5e6f7a8b-2222-4a2b-8c3d-4e5f6a7b8c9d';
const GUARDIAN_ADA = '5e6f7a8b-3333-4a2b-8c3d-4e5f6a7b8c9d';
const GUARDIAN_BEN = '5e6f7a8b-4444-4a2b-8c3d-4e5f6a7b8c9d';

const DAY = '2027-07-10';
const lookup = (
  classId: string,
  sessionId: string,
  sessionName: string,
  startsAt: string,
  endsAt: string,
  ageRange: { minAge: number; maxAge: number } | null,
): ClassLookup => ({
  classId,
  sessionId,
  className: sessionName,
  startsAt,
  endsAt,
  seriesId: classId,
  occurrences: [{ startsAt, endsAt }],
  sessionName,
  sessionPrice: { priceMinor: 45000, priceCurrency: 'USD' },
  sessionDiscount: null,
  campTimeZone: 'UTC',
  sessionAgeRange: ageRange,
  capacity: 2,
  ageRange: { minAge: 0, maxAge: 120 },
  sessionDay: DAY,
});

const CLASSES: Record<string, ClassLookup[]> = {
  [CAMP]: [
    lookup(CLASS_OPEN_1, SESSION_OPEN, 'Winter Camp', `${DAY}T10:00:00.000Z`, `${DAY}T11:00:00.000Z`, {
      minAge: 5,
      maxAge: 13,
    }),
    lookup(CLASS_OPEN_2, SESSION_OPEN, 'Winter Camp', `${DAY}T13:00:00.000Z`, `${DAY}T14:00:00.000Z`, {
      minAge: 5,
      maxAge: 13,
    }),
    lookup(CLASS_YOUNG, SESSION_YOUNG, 'Little Camp', `${DAY}T10:00:00.000Z`, `${DAY}T11:00:00.000Z`, {
      minAge: 5,
      maxAge: 12,
    }),
  ],
};

const as = (role: 'admin' | 'staff'): Actor => ({ userId: `user-${role}`, orgId: CAMP, role });

const standard = {
  camperFirstName: 'Ada',
  camperLastName: 'Lovelace',
  camperBirthDate: '2014-03-09',
  guardianName: 'Byron Lovelace',
  guardianDateOfBirth: '1979-11-02',
  guardianPhone: '555-0100',
};

function setup() {
  const repo = new InMemoryRegistrationRepository(
    { [CAMP]: [SESSION_OPEN, SESSION_YOUNG] },
    undefined,
    new InMemoryCredentialRepository(new InMemoryDatabase()),
    CLASSES,
  );
  const people = registrantPeople([adaFixture(ADA, GUARDIAN_ADA), benFixture(BEN, GUARDIAN_BEN)]);
  const service = createRegistrationService(
    repo,
    () => {
      throw new Error('no badge expected in this test');
    },
    people,
  );

  return { repo, service };
}

async function publishedForm(service: ReturnType<typeof setup>['service']) {
  const admin = as('admin');
  const form = await service.createForm(admin, {
    name: 'Winter 2027',
    sessionIds: [SESSION_OPEN, SESSION_YOUNG],
    fields: [{ kind: 'yes_no', key: 'photos', label: 'Photo consent', required: true }],
  });
  await service.publishForm(admin, form.id);

  return form.id;
}

const submission = (formId: string, sessionIds: string[], camperId = ADA) => ({
  formId,
  selections: sessionIds.map(sessionId => ({ camperId, sessionId })),
  standard,
  custom: { photos: 'yes' },
});

describe('session rules: one purchase per child per session', () => {
  it('refuses a second purchase of the same session by the same child, and writes nothing', async () => {
    const { service } = setup();
    const formId = await publishedForm(service);
    await service.submit(as('staff'), formId, submission(formId, [SESSION_OPEN]));

    await expect(service.submit(as('staff'), formId, submission(formId, [SESSION_OPEN]))).rejects.toMatchObject({
      reason: 'already_purchased',
    });
    expect(await service.listSubmissions(as('staff'), formId)).toHaveLength(1);
  });

  it('frees the purchase when its registration is withdrawn, so the child may buy the session again', async () => {
    const { service } = setup();
    const formId = await publishedForm(service);
    const first = (await service.submit(as('staff'), formId, submission(formId, [SESSION_OPEN]))).registrationId;
    await service.withdraw(as('staff'), first);

    await expect(service.submit(as('staff'), formId, submission(formId, [SESSION_OPEN]))).resolves.toHaveProperty(
      'registrationId',
      expect.any(String),
    );
  });

  it('one child named twice for one session in one submission is one choice: one purchase', async () => {
    const { service } = setup();
    const formId = await publishedForm(service);

    await expect(
      service.submit(as('staff'), formId, submission(formId, [SESSION_OPEN, SESSION_OPEN])),
    ).resolves.toHaveProperty('registrationId', expect.any(String));
  });
});

describe('session rules: age range (decision 2)', () => {
  it('refuses a child outside the session age range, names the child, the age and the range, and writes nothing', async () => {
    const { service } = setup();
    const formId = await publishedForm(service);

    const error = (await service
      .submit(as('staff'), formId, submission(formId, [SESSION_YOUNG]))
      .catch((e: unknown) => e)) as { message: string; reason: string };

    expect(error).toMatchObject({ reason: 'class_refused' });
    expect(error.message).toBe('Ada Lovelace is 13 on the day Little Camp starts. Little Camp is for ages 5 to 12.');
    expect(await service.listSubmissions(as('staff'), formId)).toEqual([]);
  });

  it('accepts a child inside the session age range', async () => {
    const { service } = setup();
    const formId = await publishedForm(service);

    await expect(service.submit(as('staff'), formId, submission(formId, [SESSION_OPEN]))).resolves.toHaveProperty(
      'registrationId',
      expect.any(String),
    );
  });
});
