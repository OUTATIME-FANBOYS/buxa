import { describe, expect, it, vi } from 'vitest';
import { suggestAutoPlacementAction, applyAutoPlacementAction } from '../../groups/autoPlaceAction';
import { previewPlacementAction } from '../../groups/previewPlacementAction';
import { setUpGroupsAction } from '../../groups/setUpGroupsAction';
import { deletePeopleAction } from '../../people/deletePeopleAction';
import { MAX_SET_UP_ROWS, TOO_MANY } from '../listLimits';

const h = vi.hoisted(() => ({ currentActor: vi.fn() }));
vi.mock('../camp', () => ({ currentActor: h.currentActor }));

const many = Array.from({ length: 10_000 }, () => crypto.randomUUID());
const session = crypto.randomUUID();

describe('bulk actions refuse an oversized list before doing any work', () => {
  it('people delete and placement', async () => {
    expect((await deletePeopleAction(many)).reasons).toEqual([TOO_MANY]);
    expect(await suggestAutoPlacementAction(session, many)).toEqual({ ok: false, message: TOO_MANY });
    const rows = many.map(id => ({ personId: id, groupId: id, roomId: id }));
    expect(await applyAutoPlacementAction(session, rows)).toMatchObject({ ok: false, message: TOO_MANY });
    expect(await previewPlacementAction({ sessionId: session, personIds: many, groupId: null, roomId: null })).toEqual({
      ok: false,
      message: TOO_MANY,
    });
    expect(h.currentActor).not.toHaveBeenCalled();
  });

  it('group set-up', async () => {
    h.currentActor.mockResolvedValue({ userId: 'u', orgId: 'o', role: 'admin' });
    const form = new FormData();
    form.set('sessionId', session);
    for (let i = 0; i <= MAX_SET_UP_ROWS; i += 1) {
      form.append('name', `Group ${i}`);
    }
    expect(await setUpGroupsAction({ status: 'idle' }, form)).toMatchObject({
      status: 'error',
      message: `Set up at most ${MAX_SET_UP_ROWS} groups at a time.`,
    });
  });
});
