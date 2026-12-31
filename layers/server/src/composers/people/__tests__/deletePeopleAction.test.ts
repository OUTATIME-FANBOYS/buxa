import { beforeEach, describe, expect, it, vi } from 'vitest';
import { settle } from '@buxa/domain';
import { conflict, forbidden } from '../../../shared/http/errors';
import { deletePeopleAction } from '../deletePeopleAction';
import { IDS } from './form';

const h = vi.hoisted(() => ({ erase: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../../shared/runtime', () => ({ getRuntime: () => ({ services: { people: { erase: h.erase } } }) }));
vi.mock('../../common/camp', () => ({
  currentActor: () => settle(() => ({ userId: 'u1', orgId: 'o1', role: 'owner' })),
}));

describe('deletePeopleAction', () => {
  beforeEach(() => vi.clearAllMocks());

  it('deletes the rest when one is refused, and says why a record blocks it, once', async () => {
    const signed = 'A signed waiver is on record, so this person cannot be deleted.';
    const ids = [1, 2, 3, 4].map(n => IDS.person.slice(0, -1) + n);
    h.erase
      .mockRejectedValueOnce(conflict(signed))
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(conflict(signed))
      .mockRejectedValueOnce(forbidden('This camp is archived'));

    expect(await deletePeopleAction(ids)).toEqual({
      deleted: [ids[1]],
      refused: [ids[0], ids[2], ids[3]],
      reasons: [signed],
    });
  });
});
