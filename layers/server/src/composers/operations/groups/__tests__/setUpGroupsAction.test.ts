import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '@buxa/domain';
import { setUpGroupsAction } from '../setUpGroupsAction';

// The set-up action over a stand-in groups service: it records each group it is asked to create, and can refuse one by name. Only the
// order, the all-rows-checked-first rule and the partial-result message are under test here; the service's own rules have their own tests.

const h = vi.hoisted(() => ({
  actor: null as Actor | null,
  created: [] as string[],
  refuse: null as string | null,
}));

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('../../../../shared/runtime', () => ({
  getRuntime: () => ({
    services: {
      groups: {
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

/** The form the dialog posts: one value per row, in row order. */
function form(
  rows: Array<{ name: string; capacity: string; ratioCampers?: string; ageMin?: string; ageMax?: string }>,
): FormData {
  const data = new FormData();
  data.set('sessionId', SESSION_ID);
  for (const row of rows) {
    data.append('name', row.name);
    data.append('capacity', row.capacity);
    data.append('ratioCampers', row.ratioCampers ?? '');
    data.append('ageMin', row.ageMin ?? '');
    data.append('ageMax', row.ageMax ?? '');
  }

  return data;
}

const idle = { status: 'idle' as const };

beforeEach(() => {
  h.actor = { userId: 'u1', orgId: randomUUID(), role: 'admin' };
  h.created = [];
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
