import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '@buxa/domain';
import { setUpGroupsAction } from '../setUpGroupsAction';

// The set-up action over a stand-in groups service. It records each group and room it is asked to create, can refuse one by name, and
// holds the rooms the session already has. Only the order, the all-rows-checked-first rule, the room reuse and the partial-result message
// are under test here; the service's own rules have their own tests.

const h = vi.hoisted(() => ({
  actor: null as Actor | null,
  created: [] as string[],
  createdRooms: [] as Array<{ name: string; location: string; capacity: number }>,
  existingRooms: [] as Array<{ id: string; name: string }>,
  refuse: null as string | null,
}));

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('../../../../shared/runtime', () => ({
  getRuntime: () => ({
    services: {
      groups: {
        listRooms: () =>
          Promise.resolve({
            ok: true as const,
            value: h.existingRooms.map(room => ({
              ...room,
              location: 'Main',
              capacity: 10,
              campers: 0,
              sessionId: 's',
            })),
          }),
        createRoom: (
          _actor: Actor,
          _sessionId: string,
          input: { name: string; location: string; capacity: number },
        ) => {
          h.createdRooms.push(input);

          return Promise.resolve({ ok: true as const, value: { id: randomUUID(), ...input } });
        },
        createGroup: (_actor: Actor, _sessionId: string, input: { name: string }) => {
          if (h.refuse === input.name) {
            return Promise.resolve({
              ok: false as const,
              failure: { reason: 'name_taken', message: 'That name is taken.' },
            });
          }
          h.created.push(input.name);

          return Promise.resolve({ ok: true as const, value: { id: randomUUID(), name: input.name } });
        },
      },
    },
  }),
}));
vi.mock('../../../admin/people/camp', () => ({ currentActor: () => Promise.resolve(h.actor) }));

const SESSION_ID = randomUUID();

interface Row {
  name: string;
  capacity: string;
  ratioCampers?: string;
  ageMin?: string;
  ageMax?: string;
  room?: string;
}

/** The form the dialog posts: one value per row, in row order. */
function form(rows: Row[]): FormData {
  const data = new FormData();
  data.set('sessionId', SESSION_ID);
  for (const row of rows) {
    data.append('name', row.name);
    data.append('capacity', row.capacity);
    data.append('ratioCampers', row.ratioCampers ?? '');
    data.append('ageMin', row.ageMin ?? '');
    data.append('ageMax', row.ageMax ?? '');
    data.append('room', row.room ?? '');
  }

  return data;
}

const idle = { status: 'idle' as const };

beforeEach(() => {
  h.actor = { userId: 'u1', orgId: randomUUID(), role: 'admin' };
  h.created = [];
  h.createdRooms = [];
  h.existingRooms = [];
  h.refuse = null;
});

describe('setUpGroupsAction', () => {
  it('creates every row in order and reports the count', async () => {
    const result = await setUpGroupsAction(
      idle,
      form([
        { name: 'Juniors', capacity: '10', ageMin: '7', ageMax: '9' },
        { name: 'Seniors', capacity: '12', ratioCampers: '6' },
      ]),
    );

    expect(result).toEqual({ status: 'success', message: 'Created 2 groups.' });
    expect(h.created).toEqual(['Juniors', 'Seniors']);
    expect(h.createdRooms).toEqual([]);
  });

  it('creates nothing when one row fails its checks, and names the row', async () => {
    const result = await setUpGroupsAction(
      idle,
      form([
        { name: 'Juniors', capacity: '10' },
        { name: 'Seniors', capacity: '' },
      ]),
    );

    expect(result.status).toBe('error');
    expect(h.created).toEqual([]);
    expect(h.createdRooms).toEqual([]);
  });

  it('keeps the groups already created when a later row is refused, and names them', async () => {
    h.refuse = 'Seniors';
    const result = await setUpGroupsAction(
      idle,
      form([
        { name: 'Juniors', capacity: '10' },
        { name: 'Seniors', capacity: '12' },
        { name: 'Teens', capacity: '8' },
      ]),
    );

    expect(result).toEqual({
      status: 'error',
      message: 'Could not create Seniors: That name is taken. Created so far: Juniors.',
    });
    expect(h.created).toEqual(['Juniors']);
  });

  it('creates a room a row names that the session does not have yet, with the group capacity', async () => {
    const result = await setUpGroupsAction(idle, form([{ name: 'Juniors', capacity: '10', room: 'Lake Cabin' }]));

    expect(result).toEqual({ status: 'success', message: 'Created 1 group and 1 room.' });
    expect(h.createdRooms).toEqual([{ name: 'Lake Cabin', location: 'To be set', capacity: 10 }]);
  });

  it('uses an existing room of the session by name, without creating it again', async () => {
    h.existingRooms = [{ id: 'r1', name: 'Lake Cabin' }];
    const result = await setUpGroupsAction(
      idle,
      form([
        { name: 'Juniors', capacity: '10', room: 'lake cabin' },
        { name: 'Seniors', capacity: '12', room: 'Lake Cabin' },
      ]),
    );

    expect(result).toEqual({ status: 'success', message: 'Created 2 groups.' });
    expect(h.createdRooms).toEqual([]);
  });

  it('creates a room that two rows name once', async () => {
    const result = await setUpGroupsAction(
      idle,
      form([
        { name: 'Juniors', capacity: '10', room: 'Barn' },
        { name: 'Seniors', capacity: '12', room: 'Barn' },
      ]),
    );

    expect(result).toEqual({ status: 'success', message: 'Created 2 groups and 1 room.' });
    expect(h.createdRooms).toHaveLength(1);
  });

  it('refuses with the no-camp message when no one is signed in to a camp', async () => {
    h.actor = null;
    const result = await setUpGroupsAction(idle, form([{ name: 'Juniors', capacity: '10' }]));

    expect(result.status).toBe('error');
    expect(h.created).toEqual([]);
  });

  it('asks for at least one group when the form has no rows', async () => {
    const data = new FormData();
    data.set('sessionId', SESSION_ID);
    const result = await setUpGroupsAction(idle, data);

    expect(result).toEqual({ status: 'error', message: 'Add at least one group.' });
  });
});
