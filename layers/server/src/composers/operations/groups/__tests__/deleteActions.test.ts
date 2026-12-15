import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '@buxa/domain';
import { deleteGroupAction } from '../deleteGroupAction';
import { deleteRoomAction } from '../deleteRoomAction';

// The delete actions over a stand-in groups service. Only the input checks and the pass-through of the service's outcome are under test;
// the refusal rule (a group or room a placement ever used) has its own tests in the repository contract.

const h = vi.hoisted(() => ({
  actor: null as Actor | null,
  deleted: [] as string[],
  refuse: null as string | null,
}));

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('../../../../shared/runtime', () => ({
  getRuntime: () => ({
    services: {
      groups: {
        deleteGroup: (_actor: Actor, groupId: string) => {
          if (h.refuse) {
            return Promise.resolve({ ok: false as const, failure: { reason: 'group_in_use', message: h.refuse } });
          }
          h.deleted.push(groupId);

          return Promise.resolve({ ok: true as const, value: undefined });
        },
        deleteRoom: (_actor: Actor, roomId: string) => {
          if (h.refuse) {
            return Promise.resolve({ ok: false as const, failure: { reason: 'room_in_use', message: h.refuse } });
          }
          h.deleted.push(roomId);

          return Promise.resolve({ ok: true as const, value: undefined });
        },
      },
    },
  }),
}));
vi.mock('../../../admin/people/camp', () => ({ currentActor: () => Promise.resolve(h.actor) }));

const SESSION_ID = randomUUID();
const TARGET_ID = randomUUID();
const IDLE = { status: 'idle' } as const;

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) {
    data.set(key, value);
  }

  return data;
}

beforeEach(() => {
  h.actor = { userId: randomUUID(), orgId: randomUUID(), role: 'admin' };
  h.deleted = [];
  h.refuse = null;
});

describe('deleteGroupAction', () => {
  it('refuses with no camp chosen, and deletes nothing', async () => {
    h.actor = null;

    const result = await deleteGroupAction(IDLE, form({ sessionId: SESSION_ID, groupId: TARGET_ID }));

    expect(result.status).toBe('error');
    expect(h.deleted).toEqual([]);
  });

  it('refuses a group id that is not an id, and deletes nothing', async () => {
    const result = await deleteGroupAction(IDLE, form({ sessionId: SESSION_ID, groupId: 'not-an-id' }));

    expect(result.status).toBe('error');
    expect(h.deleted).toEqual([]);
  });

  it('shows the service message when a placement ever used the group', async () => {
    h.refuse = 'This group has people placed in it, now or before.';

    const result = await deleteGroupAction(IDLE, form({ sessionId: SESSION_ID, groupId: TARGET_ID }));

    expect(result).toEqual({ status: 'error', message: 'This group has people placed in it, now or before.' });
    expect(h.deleted).toEqual([]);
  });

  it('deletes the group and reports it deleted', async () => {
    const result = await deleteGroupAction(IDLE, form({ sessionId: SESSION_ID, groupId: TARGET_ID }));

    expect(result.status).toBe('success');
    expect(h.deleted).toEqual([TARGET_ID]);
  });
});

describe('deleteRoomAction', () => {
  it('shows the service message when a placement ever used the room', async () => {
    h.refuse = 'This room has people placed in it, now or before.';

    const result = await deleteRoomAction(IDLE, form({ sessionId: SESSION_ID, roomId: TARGET_ID }));

    expect(result).toEqual({ status: 'error', message: 'This room has people placed in it, now or before.' });
    expect(h.deleted).toEqual([]);
  });

  it('deletes the room and reports it deleted', async () => {
    const result = await deleteRoomAction(IDLE, form({ sessionId: SESSION_ID, roomId: TARGET_ID }));

    expect(result.status).toBe('success');
    expect(h.deleted).toEqual([TARGET_ID]);
  });
});
