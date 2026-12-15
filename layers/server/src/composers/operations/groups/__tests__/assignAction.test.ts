import { beforeEach, describe, expect, it, vi } from 'vitest';
import { settle, type Role } from '@buxa/domain';
import type { AssignInput } from '@buxa/contracts';
import { idle, ratioKey, refusedKey, RATIO_REFUSAL_KEY } from '@buxa/shared';
import { forbidden } from '../../../../shared/http/errors';

// The assign action end to end, without a database: the service's outcome becomes the form's state. The form may name several
// people, one group and one room. Each person's role comes from their record (a camper as a camper, a staff member as staff, a
// participant or guardian not at all). Each person is placed on its own, so a refusal for one does not undo the others.
const services = vi.hoisted(() => ({
  groups: { assign: vi.fn() },
  people: { list: vi.fn() },
}));
const session = vi.hoisted<{ role: Role | null }>(() => ({ role: 'staff' }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@buxa/server/shared/runtime', () => ({ getRuntime: () => ({ services }) }));
vi.mock('@buxa/server/composers/admin/people/camp', () => ({
  currentActor: () => settle(() => (session.role ? { userId: 'u1', orgId: 'o1', role: session.role } : null)),
}));

const { assignAction } = await import('../assignAction');

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const ADA = '22222222-2222-4222-8222-222222222222';
const GRACE = '33333333-3333-4333-8333-333333333333';
const RHEA = '66666666-6666-4666-8666-666666666666';
const SAM = '77777777-7777-4777-8777-777777777777';
const GUS = '88888888-8888-4888-8888-888888888888';
const PAT = '99999999-9999-4999-8999-999999999999';
const GROUP_ID = '44444444-4444-4444-8444-444444444444';
const ROOM_ID = '55555555-5555-4555-8555-555555555555';

/** The people in the camp, with the roles their records hold. */
const PEOPLE = [
  { id: ADA, givenName: 'Ada', familyName: 'Lovelace', roles: ['camper'] },
  { id: GRACE, givenName: 'Grace', familyName: 'Hopper', roles: ['camper', 'participant'] },
  { id: RHEA, givenName: 'Rhea', familyName: 'Halvorsen', roles: ['camper'] },
  { id: SAM, givenName: 'Sam', familyName: 'Rivera', roles: ['instructor'] },
  { id: GUS, givenName: 'Gus', familyName: 'Ortiz', roles: ['guardian', 'instructor'] },
  { id: PAT, givenName: 'Pat', familyName: 'Quinn', roles: ['participant'] },
];

function placeForm(personIds: string[] = [ADA], extra: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set('sessionId', SESSION_ID);
  form.set('groupId', GROUP_ID);
  form.set('roomId', ROOM_ID);
  for (const personId of personIds) {
    form.append('personId', personId);
  }
  for (const [name, value] of Object.entries(extra)) {
    form.set(name, value);
  }

  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  session.role = 'staff';
  services.people.list.mockResolvedValue(PEOPLE);
});

describe('assignAction', () => {
  it('places a person and reports the success in plain words', async () => {
    services.groups.assign.mockResolvedValue({ ok: true, value: { personName: 'Ada Lovelace' } });

    const state = await assignAction(idle, placeForm());

    expect(state).toEqual({ status: 'success', message: 'Ada Lovelace is placed.' });
  });

  it('places two campers in one go, each with the same group and room', async () => {
    services.groups.assign.mockResolvedValueOnce({ ok: true, value: { personName: 'Ada Lovelace' } });
    services.groups.assign.mockResolvedValueOnce({ ok: true, value: { personName: 'Grace Hopper' } });

    const state = await assignAction(idle, placeForm([ADA, GRACE]));

    expect(services.groups.assign).toHaveBeenCalledTimes(2);
    for (const [, input] of services.groups.assign.mock.calls) {
      expect(input).toMatchObject({ groupId: GROUP_ID, roomId: ROOM_ID, role: 'camper' });
    }
    expect(services.groups.assign.mock.calls.map(call => (call[1] as AssignInput).personId)).toEqual([ADA, GRACE]);
    expect(state).toEqual({ status: 'success', message: '2 people are placed.' });
  });

  it('places a staff member as staff and a guardian who instructs as staff, from their records', async () => {
    services.groups.assign.mockResolvedValue({ ok: true, value: { personName: 'x' } });

    await assignAction(idle, placeForm([SAM, GUS]));

    expect(
      services.groups.assign.mock.calls.map(call => [(call[1] as AssignInput).personId, (call[1] as AssignInput).role]),
    ).toEqual([
      [SAM, 'staff'],
      [GUS, 'staff'],
    ]);
  });

  it('does not place a participant, who is not a camper or staff, and says so', async () => {
    const state = await assignAction(idle, placeForm([PAT]));

    expect(services.groups.assign).not.toHaveBeenCalled();
    expect(state).toEqual({
      status: 'error',
      message: 'This person is not a camper or staff, so they cannot be placed in a group.',
      fieldErrors: { [refusedKey(PAT)]: 'This person is not a camper or staff, so they cannot be placed in a group.' },
    });
  });

  it('reports a partial result in plain words and keeps the people who were placed', async () => {
    services.groups.assign
      .mockResolvedValueOnce({ ok: true, value: { personName: 'Ada Lovelace' } })
      .mockResolvedValueOnce({ ok: true, value: { personName: 'Grace Hopper' } })
      .mockResolvedValueOnce({
        ok: false,
        failure: {
          reason: 'age_out_of_range',
          message: 'This group is for ages 8 to 12. The camper is 6 on the first day of the session.',
          refusal: { kind: 'refuse', reason: 'age_out_of_range', age: 6, range: { minAge: 8, maxAge: 12 } },
        },
      });

    const state = await assignAction(idle, placeForm([ADA, GRACE, RHEA]));

    expect(services.groups.assign).toHaveBeenCalledTimes(3);
    expect(state).toEqual({
      status: 'error',
      message: 'Placed 2 of 3. Rhea Halvorsen could not be placed: below the minimum age.',
      fieldErrors: {
        [refusedKey(RHEA)]: 'This group is for ages 8 to 12. The camper is 6 on the first day of the session.',
      },
    });
  });

  it('names a single person refused with the full sentence', async () => {
    services.groups.assign.mockResolvedValue({
      ok: false,
      failure: { reason: 'group_full', message: 'This group is full (4 campers).' },
    });

    const state = await assignAction(idle, placeForm());

    expect(state).toEqual({
      status: 'error',
      message: 'This group is full (4 campers).',
      fieldErrors: { [refusedKey(ADA)]: 'This group is full (4 campers).' },
    });
  });

  it('shows a ratio refusal under the form and marks it for the override', async () => {
    services.groups.assign.mockResolvedValue({
      ok: false,
      failure: { reason: 'ratio', message: 'This group would have 5 campers for 1 staff.' },
    });

    const state = await assignAction(idle, placeForm());

    expect(state).toEqual({
      status: 'error',
      message: 'This group would have 5 campers for 1 staff.',
      fieldErrors: {
        [RATIO_REFUSAL_KEY]: 'This group would have 5 campers for 1 staff.',
        [refusedKey(ADA)]: 'This group would have 5 campers for 1 staff.',
        [ratioKey(ADA)]: 'This group would have 5 campers for 1 staff.',
      },
    });
  });

  it('passes an override reason to the service, from the place dialog', async () => {
    services.groups.assign.mockResolvedValue({ ok: true, value: { personName: 'Ada Lovelace' } });

    await assignAction(idle, placeForm([ADA], { overrideReason: '  Staff on the way  ' }));

    expect(services.groups.assign).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ override: { reason: 'Staff on the way' }, role: 'camper' }),
    );
  });

  it('turns a 403 from the service (a viewer placing someone) into a form message, not a crash', async () => {
    session.role = 'viewer';
    services.groups.assign.mockRejectedValue(forbidden('Your role cannot do this'));

    const state = await assignAction(idle, placeForm());

    expect(state).toEqual({ status: 'error', message: 'Your role cannot do this.' });
  });
});
